const cors={"Access-Control-Allow-Origin":"https://nildaproduction.github.io","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json","Cache-Control":"no-store"};
const out=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:cors});
const env=(s:string)=>Deno.env.get(s)||"";
const ready=()=>({youtube:!!env("YOUTUBE_API_KEY"),tiktok:!!(env("TIKTOK_CLIENT_KEY")&&env("TIKTOK_CLIENT_SECRET")),recognition:!!env("AUDD_API_TOKEN")});
const timed=(url:string,opts:RequestInit={})=>fetch(url,{...opts,signal:AbortSignal.timeout(20000)});
const cache=new Map<string,{until:number,value:unknown}>();
let ttToken="",ttExpiry=0;
const clean=(x:unknown)=>String(x??"").slice(0,500);
async function getTikTokToken(){
 if(ttToken&&ttExpiry>Date.now())return ttToken;
 const res=await timed("https://open.tiktokapis.com/v2/oauth/token/",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_key:env("TIKTOK_CLIENT_KEY").trim(),client_secret:env("TIKTOK_CLIENT_SECRET").trim(),grant_type:"client_credentials"})});
 const data=await res.json().catch(()=>({}));if(!res.ok||!data.access_token){
  const raw=typeof data.error==="string"?data.error:data.error?.code;
  const code=typeof raw==="string"&&/^[a-zA-Z0-9_]{1,64}$/.test(raw)?raw:"unknown_error";
  const hint=code==="invalid_client"?"Check that the Production Client Key and Client Secret are copied from the same standard TikTok application.":code==="unauthorized_client"||code==="client_not_authorized"||code==="access_denied"?"TikTok has not authorised this app for client access; check production status and product approval.":"Check production credentials and application approval.";
  throw Error("TikTok token request failed (HTTP "+res.status+", "+code+"). "+hint);
 }
 ttToken=data.access_token;ttExpiry=Date.now()+Math.max(0,Number(data.expires_in||0)-60)*1000;return ttToken;
}
async function chart(platform:string,country:string){
 const key=platform+":"+country,old=cache.get(key);if(old&&old.until>Date.now())return old.value;
 let rows:unknown[]=[],source="";
 if(platform==="youtube"){
  if(!ready().youtube)throw Error("Missing YOUTUBE_API_KEY in Supabase secrets.");
  const params=new URLSearchParams({part:"snippet,statistics",chart:"mostPopular",regionCode:country,videoCategoryId:"10",maxResults:"50",key:env("YOUTUBE_API_KEY")});
  const res=await timed("https://www.googleapis.com/youtube/v3/videos?"+params);const d=await res.json();
  if(!res.ok||!Array.isArray(d.items))throw Error("YouTube music popularity feed unavailable (HTTP "+res.status+"). Check API access or territory.");
  rows=d.items.map((x:any,i:number)=>({title:clean(x.snippet?.title),artist:clean(x.snippet?.channelTitle),rank:i+1,url:"https://www.youtube.com/watch?v="+x.id,artwork:clean(x.snippet?.thumbnails?.medium?.url),videoId:clean(x.id),views:clean(x.statistics?.viewCount),artistIsChannel:true}));source="YouTube Data API · popular music videos (not official Top Songs chart)";
 }else if(platform==="tiktok"){
  if(!ready().tiktok)throw Error("Missing TikTok client key and secret. Approved discovery.cml.read access required.");
  const token=await getTikTokToken();const params=new URLSearchParams({genre:"ALL",country_code:country,date_range:"7DAY"});
  const res=await timed("https://open.tiktokapis.com/v2/discovery/cml/trending_list/?"+params,{headers:{Authorization:"Bearer "+token}});const d=await res.json();
  if(!res.ok||d.error?.code!=="ok"||!Array.isArray(d.data?.list)){
   const raw=d.error?.code;const code=typeof raw==="string"&&/^[a-zA-Z0-9_]{1,64}$/.test(raw)?raw:"unexpected_response";
   const hint=code==="scope_not_authorized"?"Request and obtain discovery.cml.read approval.":code==="client_not_authorized"?"Content Posting API product approval is required.":code==="invalid_params"?"Selected territory or chart parameters may not be supported.":code==="access_token_invalid"?"Token rejected; retry after checking app access.":"Check approval and territory.";
   if(code==="access_token_invalid"){ttToken="";ttExpiry=0;}
   throw Error("TikTok chart request failed (HTTP "+res.status+", "+code+"). "+hint);
  }
  rows=d.data.list.map((x:any)=>({title:clean(x.commercial_music_name),artist:clean(x.artist),rank:Number(x.rank_position)||null,artwork:clean(x.thumbnail_url),genre:Array.isArray(x.genres)?x.genres.join(", "):"",platformId:clean(x.commercial_music_id)}));source="TikTok Commercial Music Library · last 7 days";
 }else throw Error("Unsupported platform.");
 const result={rows,source,checkedAt:new Date().toISOString()};cache.set(key,{until:Date.now()+900000,value:result});return result;
}

// Track metadata is lookup-only: no catalog writes, no arbitrary remote URLs.
const exact=(v:unknown)=>String(v??"").normalize("NFKC").toLowerCase().replace(/[’‘]/g,"'").replace(/\s+/g," ").trim();
const link=(raw:unknown,hosts:string[])=>{try{const u=new URL(String(raw??""));return u.protocol==="https:"&&!u.username&&!u.password&&hosts.includes(u.hostname)?u.href:"";}catch{return "";}};
const cover=(raw:unknown)=>{
 try{const value=String(raw??"").replace(/\{w\}/g,"600").replace(/\{h\}/g,"600").replace(/\{f\}/g,"jpg").replace(/\{c\}/g,"bb");
 const u=new URL(value);
 return u.protocol==="https:"&&!u.username&&!u.password&&(/(^|\.)mzstatic\.com$/.test(u.hostname)||u.hostname==="i.scdn.co")&&!/[{}]|%7B|%7D/i.test(u.href)?u.href:"";
 }catch{return "";}
};
const albumKey=(v:unknown)=>exact(v).replace(/\s+-\s+(?:single|ep)$/,'');
function uniqueAlbum<T>(rows:T[],album:string,albumOf:(r:T)=>unknown){
 if(!rows.length)return null;
 if(album){const matching=rows.filter(r=>albumKey(albumOf(r))===albumKey(album));return matching[0]||null;}
 const releases=new Set(rows.map(r=>albumKey(albumOf(r))));return releases.size===1?rows[0]:null;
}
async function appleMetadata(title:string,artist:string,album:string){
 for(const country of ["ke","us"]){
  const q=new URLSearchParams({term:artist+" "+title,entity:"song",country,limit:"25"});
  const response=await timed("https://itunes.apple.com/search?"+q);
  if(!response.ok)throw Error("Apple Music lookup unavailable");
  const json=await response.json();
  const rows=(Array.isArray(json.results)?json.results:[]).filter((r:any)=>r.wrapperType==="track"&&r.kind==="song"&&exact(r.trackName)===exact(title)&&exact(r.artistName)===exact(artist));
  const match=uniqueAlbum<any>(rows,album,r=>r.collectionName);
  if(match)return {appleUrl:link(match.trackViewUrl,["music.apple.com","itunes.apple.com"]),artwork:cover(match.artworkUrl100),album:clean(match.collectionName),releaseDate:clean(match.releaseDate).slice(0,10),genre:clean(match.primaryGenreName),artworkSource:"Apple Music"};
 }
 return {};
}
let spotifyToken="",spotifyExpires=0;
async function spotifyMetadata(title:string,artist:string,album:string){
 const client=env("SPOTIFY_CLIENT_ID"),secret=env("SPOTIFY_CLIENT_SECRET");if(!client||!secret)return {};
 if(!spotifyToken||Date.now()>=spotifyExpires){
  const r=await timed("https://accounts.spotify.com/api/token",{method:"POST",headers:{Authorization:"Basic "+btoa(client+":"+secret),"Content-Type":"application/x-www-form-urlencoded"},body:"grant_type=client_credentials"});
  if(!r.ok)throw Error("Spotify metadata unavailable");const d=await r.json();if(!d.access_token)throw Error("Spotify metadata unavailable");spotifyToken=d.access_token;spotifyExpires=Date.now()+Math.max(0,Number(d.expires_in||0)-60)*1000;
 }
 const query=(x:string)=>x.replace(/["\\]/g,"").slice(0,200);
 const q=new URLSearchParams({q:'track:"'+query(title)+'" artist:"'+query(artist)+'"',type:"track",market:"KE",limit:"10"});
 const r=await timed("https://api.spotify.com/v1/search?"+q,{headers:{Authorization:"Bearer "+spotifyToken}});
 if(!r.ok){if(r.status===401)spotifyToken="";throw Error("Spotify search unavailable");}
 const d=await r.json(),rows=(Array.isArray(d.tracks?.items)?d.tracks.items:[]).filter((x:any)=>exact(x.name)===exact(title)&&Array.isArray(x.artists)&&(exact(x.artists[0]?.name)===exact(artist)||exact(x.artists.map((a:any)=>a.name).join(", "))===exact(artist)));
 const m=uniqueAlbum<any>(rows,album,x=>x.album?.name);if(!m)return {};
 return {spotifyUrl:link(m.external_urls?.spotify,["open.spotify.com"]),artwork:cover(m.album?.images?.[0]?.url),artworkSource:"Spotify",album:clean(m.album?.name)};
}
async function youtubeMetadata(title:string,artist:string){
 if(!ready().youtube)return {};
 const q=new URLSearchParams({part:"snippet",type:"video",q:artist+" "+title,maxResults:"10",videoCategoryId:"10",key:env("YOUTUBE_API_KEY")});
 const r=await timed("https://www.googleapis.com/youtube/v3/search?"+q);if(!r.ok)throw Error("YouTube lookup unavailable");
 const d=await r.json();const candidate=(Array.isArray(d.items)?d.items:[]).find((x:any)=>/^[A-Za-z0-9_-]{11}$/.test(x.id?.videoId||"")&&exact(x.snippet?.channelTitle)===exact(artist+" - Topic")&&exact(x.snippet?.title)===exact(title));
 return candidate?{youtubeUrl:"https://www.youtube.com/watch?v="+candidate.id.videoId,youtubeMusicUrl:"https://music.youtube.com/watch?v="+candidate.id.videoId}:{};
}
async function trackMetadata(body:any){
 const title=clean(body.title).trim().slice(0,250),artist=clean(body.artist).trim().slice(0,250),album=clean(body.album).trim().slice(0,250);
 if(!title||!artist)throw Error("Song title and artist are required");
 const key="track:"+JSON.stringify([exact(title),exact(artist),exact(album),!!body.hasApple,!!body.hasSpotify,!!body.hasArtwork,!!body.hasYouTube]);
 const previous=cache.get(key);if(previous&&previous.until>Date.now())return previous.value;
 const [apple,spotify,youtube]=await Promise.allSettled([
  body.hasApple&&body.hasArtwork?Promise.resolve({}):appleMetadata(title,artist,album),
  body.hasSpotify&&body.hasArtwork?Promise.resolve({}):spotifyMetadata(title,artist,album),
  body.hasYouTube?Promise.resolve({}):youtubeMetadata(title,artist)
 ]);
 const a:any=apple.status==="fulfilled"?apple.value:{};
 const s:any=spotify.status==="fulfilled"?spotify.value:{};
 const y:any=youtube.status==="fulfilled"?youtube.value:{};
 const metadata={appleUrl:a.appleUrl||"",spotifyUrl:s.spotifyUrl||"",youtubeUrl:y.youtubeUrl||"",youtubeMusicUrl:y.youtubeMusicUrl||"",artwork:a.artwork||s.artwork||"",artworkSource:a.artwork?a.artworkSource:s.artwork?s.artworkSource:"",album:a.album||s.album||album,genre:a.genre||"",releaseDate:a.releaseDate||"",partial:[apple,spotify,youtube].some(v=>v.status==="rejected")};
 if(cache.size>300)cache.clear();
 cache.set(key,{until:Date.now()+(metadata.partial?60000:21600000),value:metadata});return metadata;
}
Deno.serve(async(req)=>{
 if(req.method==="OPTIONS")return new Response(null,{headers:cors});
 if(req.method!=="POST")return out({error:"Method not allowed"},405);
 try{
  const auth=req.headers.get("Authorization")||"";if(!/^Bearer \S+$/.test(auth))return out({error:"Sign in required"},401);
  const base=env("SUPABASE_URL"),apikey=env("SUPABASE_ANON_KEY");
  const headers={Authorization:auth,apikey};
  const userRes=await timed(base+"/auth/v1/user",{headers});if(!userRes.ok)return out({error:"Invalid session"},401);
  const user=await userRes.json();
  // Only the configured workspace owner may consume provider credentials.
  const owner=env("LIVY_INTELLIGENCE_OWNER_ID");if(!owner||user.id!==owner)return out({error:"Configure LIVY_INTELLIGENCE_OWNER_ID for your workspace before connecting providers."},403);
  const content=req.headers.get("content-type")||"";
  if(content.includes("multipart/form-data")){
   if(!ready().recognition)return out({error:"Missing AUDD_API_TOKEN in Supabase secrets."},503);
   if(Number(req.headers.get("content-length")||0)>2200000)return out({error:"Audio too large"},413);
   const form=await req.formData(),file=form.get("file");
   if(!(file instanceof File)||!file.size||file.size>2000000||!(/^(audio|video)\//.test(file.type)))return out({error:"Use a short audio recording under 2 MB."},400);
   const send=new FormData();send.set("api_token",env("AUDD_API_TOKEN"));send.set("return","apple_music,spotify");send.set("file",file);
   const res=await timed("https://api.audd.io/",{method:"POST",body:send});const d=await res.json();
   if(!res.ok||d.status!=="success")return out({error:"Recognition provider rejected the request. Check token or remaining quota."},502);
   const m=d.result;if(!m)return out({match:null});
   return out({match:{title:clean(m.title),artist:clean(m.artist),album:clean(m.album),releaseDate:clean(m.release_date),url:link(m.song_link,["song.link","odesli.co"]),artwork:cover(m.apple_music?.artwork?.url)||cover(m.spotify?.album?.images?.[0]?.url),artworkSource:cover(m.apple_music?.artwork?.url)?"Apple Music":cover(m.spotify?.album?.images?.[0]?.url)?"Spotify":"",appleUrl:link(m.apple_music?.url,["music.apple.com","itunes.apple.com"]),spotifyUrl:link(m.spotify?.external_urls?.spotify,["open.spotify.com"]),genre:Array.isArray(m.apple_music?.genreNames)?m.apple_music.genreNames.join(", "):""},source:"AudD"});
  }
  const body=await req.json();if(body.action==="status")return out({configured:ready()});
  if(body.action==="track-metadata")return out(await trackMetadata(body));
  if(body.action==="chart"&&["youtube","tiktok"].includes(body.platform)&&/^[A-Z]{2}$/.test(body.country))return out(await chart(body.platform,body.country));
  return out({error:"Invalid request"},400);
 }catch(e){return out({error:e instanceof Error?e.message:"Provider unavailable"},502);}
});