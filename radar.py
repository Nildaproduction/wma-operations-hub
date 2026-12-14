import os,json,urllib.request as u,urllib.parse as p,datetime,smtplib,ssl,base64
from email.message import EmailMessage
BASE='https://gzmngvikyglzczxzyxwx.supabase.co'; KEY='sb_publishable_2_OnrnNK1yjfRlPdcnWzpQ_tBFlZ-Zb'
def req(url,body=None,headers=None,method=None):
    with u.urlopen(u.Request(url,data=body,headers=headers or {},method=method),timeout=30) as r:return json.load(r) if r.status!=204 else None
h={'apikey':KEY,'Content-Type':'application/json'}
a=req(BASE+'/auth/v1/token?grant_type=password',json.dumps({'email':os.environ['LIVY_EMAIL'],'password':os.environ['LIVY_PASSWORD']}).encode(),h);h['Authorization']='Bearer '+a['access_token']; uid=a['user']['id']; url=BASE+'/rest/v1/livy_radar?user_id=eq.'+uid
rows=req(url,headers=h)
if not rows: print('Configure watchlist in app first');exit()
r=rows[0]; existing={x['id']:x for x in r['releases']}; new=[]; errors=[]; now=datetime.datetime.now(datetime.timezone.utc); cutoff=(now-datetime.timedelta(days=30)).date().isoformat()
sp=None
if os.getenv('SPOTIFY_CLIENT_ID') and os.getenv('SPOTIFY_CLIENT_SECRET'):
    try:sp=req('https://accounts.spotify.com/api/token',b'grant_type=client_credentials',{'Authorization':'Basic '+base64.b64encode((os.environ['SPOTIFY_CLIENT_ID']+':'+os.environ['SPOTIFY_CLIENT_SECRET']).encode()).decode(),'Content-Type':'application/x-www-form-urlencoded'})['access_token']
    except Exception:errors.append('Spotify authentication failed')
def add(id,artist,title,date,link,source,kind):
    if len(date)<10 or date[:10]<cutoff or id in existing:return
    x=dict(id=id,artist=artist,title=title,date=date[:10],url=link,source=source,kind=kind,status='Awaiting review');existing[id]=x;new.append(x)
for w in r['watchlist']:
    if w.get('apple'):
        try:
            data=req('https://itunes.apple.com/lookup?'+p.urlencode({'id':w['apple'],'entity':'album','limit':100,'country':'KE'}))
            for x in data['results']:
                if x.get('wrapperType')=='collection' and str(x.get('artistId'))==w['apple']:add('apple:'+str(x['collectionId']),w['name'],x['collectionName'],x.get('releaseDate',''),x['collectionViewUrl'],'Apple Music','Release')
        except Exception:errors.append('Apple lookup failed: '+w['name'])
    if sp and w.get('spotify'):
        try:
            data=req('https://api.spotify.com/v1/artists/'+p.quote(w['spotify'],safe='')+'/albums?include_groups=album,single&market=KE&limit=20',headers={'Authorization':'Bearer '+sp})
            for x in data['items']:add('spotify:'+x['id'],w['name'],x['name'],x.get('release_date',''),x['external_urls']['spotify'],'Spotify',x.get('album_type','Release'))
        except Exception:errors.append('Spotify lookup failed: '+w['name'])
# Optimistic guard prevents overwriting a concurrent release status edit.
if new:
    h['Prefer']='return=representation'; guard='&releases=eq.'+p.quote(json.dumps(r['releases'],separators=(',',':')),safe=''); result=req(url+guard,json.dumps({'releases':list(existing.values()),'checked_at':now.isoformat()}).encode(),h,'PATCH')
    if not result:raise RuntimeError('Concurrent radar change; retry scan')
else:req(url,json.dumps({'checked_at':now.isoformat()}).encode(),h,'PATCH')
if os.getenv('GMAIL_APP_PASSWORD') and (new or now.hour==4):
    msg=EmailMessage();msg['From']=os.environ['GMAIL_SENDER'];msg['To']='livingstonemwamsindo@gmail.com';msg['Subject']='LIVY — Release Radar';msg.set_content('\n\n'.join([f'{len(new)} new platform release detections (not unique songs).']+[f"{x['artist']} — {x['title']}\n{x['date']} | {x['source']}\n{x['url']}" for x in new]+errors));
    with smtplib.SMTP_SSL('smtp.gmail.com',465,context=ssl.create_default_context()) as s:s.login(os.environ['GMAIL_SENDER'],os.environ['GMAIL_APP_PASSWORD']);s.send_message(msg)
print('Detections:',len(new),'Errors:',len(errors))
if errors:print('\n'.join(errors))
