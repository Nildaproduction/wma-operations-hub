package africa.wma.livylisten;

import android.app.*;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.*;
import android.media.projection.*;
import android.os.*;
import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;

public class ListenService extends Service {
    interface Callback { void event(String type,String value); }
    static volatile Callback callback;
    private volatile boolean running;
    private volatile AudioRecord record;
    private MediaProjection projection;
    private Thread worker;
    private static final int RATE=16000, CLIP_SAMPLES=RATE*10;
    private Callback receiver;
    private void send(String type,String value){Callback c=receiver;if(c!=null&&c==callback)c.event(type,value);}
    @Override public IBinder onBind(Intent intent){return null;}
    @Override public int onStartCommand(Intent intent,int flags,int startId){
        if(running)return START_NOT_STICKY;
        if(intent==null){stopSelf();return START_NOT_STICKY;}
        receiver=callback;
        Intent token;
        if(Build.VERSION.SDK_INT>=33)token=intent.getParcelableExtra("projection",Intent.class);
        else token=intent.getParcelableExtra("projection");
        try {
            NotificationManager nm=getSystemService(NotificationManager.class);
            nm.createNotificationChannel(new NotificationChannel("livy_listen","Music recognition",NotificationManager.IMPORTANCE_LOW));
            Intent open=new Intent(this,MainActivity.class);
            PendingIntent pending=PendingIntent.getActivity(this,0,open,PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
            Notification n=new Notification.Builder(this,"livy_listen").setSmallIcon(android.R.drawable.ic_btn_speak_now).setContentTitle("LIVY Listen").setContentText("Identifying music").setContentIntent(pending).setOngoing(true).build();
            int type=ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE;
            if(token!=null)type|=ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION;
            startForeground(101,n,type);
            running=true;
            if(token!=null){
                try{
                    projection=getSystemService(MediaProjectionManager.class).getMediaProjection(Activity.RESULT_OK,token);
                    if(projection!=null)projection.registerCallback(new MediaProjection.Callback(){@Override public void onStop(){if(running){running=false;send("error","Audio access ended. Tap to try again.");stopSelf();}}},new Handler(Looper.getMainLooper()));
                }catch(Exception ignored){projection=null;}
            }
            worker=new Thread(this::capture,"livy-audio");worker.start();
        }catch(Exception e){send("error","Audio permission or foreground capture unavailable.");stopSelf();}
        return START_NOT_STICKY;
    }
    @android.annotation.SuppressLint("MissingPermission")
    private AudioRecord makeRecord(boolean playback){
        if(checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)!=android.content.pm.PackageManager.PERMISSION_GRANTED)throw new SecurityException("Audio permission not granted");
        AudioFormat format=new AudioFormat.Builder().setSampleRate(RATE).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_IN_MONO).build();
        int min=AudioRecord.getMinBufferSize(RATE,AudioFormat.CHANNEL_IN_MONO,AudioFormat.ENCODING_PCM_16BIT);
        AudioRecord.Builder b=new AudioRecord.Builder().setAudioFormat(format).setBufferSizeInBytes(Math.max(8192,min*2));
        if(playback){
            AudioPlaybackCaptureConfiguration cfg=new AudioPlaybackCaptureConfiguration.Builder(projection)
              .addMatchingUsage(AudioAttributes.USAGE_MEDIA).addMatchingUsage(AudioAttributes.USAGE_GAME).addMatchingUsage(AudioAttributes.USAGE_UNKNOWN).build();
            b.setAudioPlaybackCaptureConfig(cfg);
        }else b.setAudioSource(MediaRecorder.AudioSource.MIC);
        AudioRecord r=b.build();if(r.getState()!=AudioRecord.STATE_INITIALIZED){r.release();throw new IllegalStateException("Audio input unavailable");}return r;
    }
    private void closeRecord(){AudioRecord r=record;record=null;if(r!=null){try{r.stop();}catch(Exception ignored){}try{r.release();}catch(Exception ignored){}}}
    private void startRecord(boolean playback){record=makeRecord(playback);record.startRecording();}
    private void capture(){
        boolean playback=projection!=null;
        try{
            if(playback){try{startRecord(true);}catch(Exception e){closeRecord();playback=false;startRecord(false);}}
            else startRecord(false);
            send("ready","");
            short[] chunk=new short[1024];
            for(int clip=0;clip<3&&running;clip++){
                ByteArrayOutputStream pcm=new ByteArrayOutputStream(CLIP_SAMPLES*2);int count=0;long power=0;int tested=0;
                long deadline=SystemClock.elapsedRealtime()+15000;
                while(running&&count<CLIP_SAMPLES&&SystemClock.elapsedRealtime()<deadline){
                    AudioRecord r=record;if(r==null)throw new IllegalStateException("Input stopped");
                    int n=r.read(chunk,0,Math.min(chunk.length,CLIP_SAMPLES-count),AudioRecord.READ_NON_BLOCKING);
                    if(n<0)throw new IllegalStateException("Audio input stopped");
                    if(n==0){SystemClock.sleep(12);continue;}
                    for(int k=0;k<n;k++){short v=chunk[k];pcm.write(v&255);pcm.write((v>>8)&255);if(tested<RATE*2){power+=(long)v*v;tested++;}}
                    count+=n;
                    // A blocked/silent playback stream is not a valid clip. Switch automatically.
                    if(playback&&tested>=RATE*2&&power/tested<64){
                        closeRecord();playback=false;startRecord(false);pcm.reset();count=0;tested=0;power=0;deadline=SystemClock.elapsedRealtime()+15000;
                    }
                }
                if(!running)break;
                if(count<CLIP_SAMPLES)throw new IllegalStateException("No complete audio sample");
                send("clip",Base64.encodeToString(wav(pcm.toByteArray()),Base64.NO_WRAP));
            }
            if(running)send("done","");
        }catch(Exception e){if(running)send("error","Could not record music. Check audio permissions and try again.");}
        finally{running=false;closeRecord();stopSelf();}
    }
    static byte[] wav(byte[] pcm){
        ByteBuffer b=ByteBuffer.allocate(44+pcm.length).order(ByteOrder.LITTLE_ENDIAN);
        b.put(new byte[]{'R','I','F','F'}).putInt(36+pcm.length).put(new byte[]{'W','A','V','E','f','m','t',' '}).putInt(16).putShort((short)1).putShort((short)1).putInt(RATE).putInt(RATE*2).putShort((short)2).putShort((short)16).put(new byte[]{'d','a','t','a'}).putInt(pcm.length).put(pcm);
        return b.array();
    }
    @Override public void onDestroy(){
        running=false;closeRecord();if(projection!=null){try{projection.stop();}catch(Exception ignored){}projection=null;}stopForeground(STOP_FOREGROUND_REMOVE);super.onDestroy();
    }
}
