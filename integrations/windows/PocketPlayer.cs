using System;
using System.Drawing;
using System.IO;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using System.Text.RegularExpressions;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

// Audio only. No interactive player, capture path or visible top-level UI.
sealed class PocketPlayer : Form {
    readonly WebView2 view = new WebView2();
    readonly Timer clock = new Timer { Interval = 950 };
    readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 410000 };
    readonly string address, storage, proxy;
    readonly bool direct,local;
    CoreWebView2 core;
    bool busy, closing, observed, released,guarded,userMuted,checkFocus,paused;
    readonly TaskCompletionSource<bool> drained = new TaskCompletionSource<bool>();
    CoreWebView2Environment environment;
    [System.Runtime.InteropServices.DllImport("user32.dll")]
    static extern bool SetProcessDPIAware();
    const int volume=25;
    DateTime opened = DateTime.UtcNow;
    protected override bool ShowWithoutActivation { get { return true; } }

    [STAThread] static void Main(string[] args) {
        int part;
        if (((args.Length!=5&&args.Length!=6) || args[4]!="music") || !Regex.IsMatch(args[0], @"\A(?:BV[0-9a-zA-Z]{10}|ne:[1-9]\d{0,14}|http://127\.0\.0\.1:[1-9]\d{0,4}/media/[a-f0-9-]{36}/audio/[0-9a-f]{24})\z") ||
            !int.TryParse(args[1], out part) || part < 1 || part > 10000 || !Path.IsPathRooted(args[2])) return;
        SetProcessDPIAware();
        System.Net.ServicePointManager.SecurityProtocol=System.Net.SecurityProtocolType.Tls12;
        Console.SetOut(new StreamWriter(Console.OpenStandardOutput(),new UTF8Encoding(false)){AutoFlush=true});
        Console.SetIn(new StreamReader(Console.OpenStandardInput(),Encoding.UTF8));
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new PocketPlayer(args[0],part,args[2],args[3],args.Length==6?args[5]:"auto"));
    }
    PocketPlayer(string bv,int part,string data,string gateway,string policy) {
        guarded=policy=="quiet";checkFocus=policy!="manual";
        proxy=gateway;
        storage=data;
        local=bv.StartsWith("http:");
        direct=local||bv.StartsWith("ne:");
        address=local?bv:direct?"https://music.163.com/song/media/outer/url?id="+bv.Substring(3)+".mp3":"https://player.bilibili.com/player.html?bvid="+bv+"&p="+part+"&autoplay=1&muted=0&danmaku=0&refer=0";
        StartPosition=FormStartPosition.Manual;
        view.Dock=DockStyle.Fill;Controls.Add(view);
        ShowInTaskbar=false;FormBorderStyle=FormBorderStyle.None;Opacity=0;
        Size=new Size(440,300);Location=new Point(-10000,-10000);
        clock.Tick+=delegate { Sample(); };
        Shown+=delegate { ReadPipe(); OpenPlayer(); };
        FormClosing+=Finish;
    }
    async void Finish(object sender, FormClosingEventArgs e) {
        if(released)return;
        e.Cancel=true;
        if(closing)return;
        closing=true;clock.Stop();Hide();
        view.Dispose();clock.Dispose();
        // Keep the UI dispatcher alive until Edge signals that its renderer, audio and GPU processes have exited.
        if(environment!=null)await Task.WhenAny(drained.Task,Task.Delay(3600));
        released=true;
        BeginInvoke(new Action(Close));
    }
    async void ReadPipe(){
        try {
            while(!closing){
                var input=await Task.Run(()=>Console.ReadLine());
                if(closing)return;
                if(input==null){Close();return;}
                Command(input);
            }
        }catch{if(!closing)Close();}
    }
    void Report(object sample) {
        if(closing)return;
        try{Console.WriteLine(json.Serialize(sample));Console.Out.Flush();}
        catch(IOException){Close();}
    }
    async void OpenPlayer(){
        string stage="environment";
        try{
            var options=local?new CoreWebView2EnvironmentOptions("--no-proxy-server"):WebSurface.Options(proxy);
            options.AdditionalBrowserArguments+=" --autoplay-policy=no-user-gesture-required";
            var env=await CoreWebView2Environment.CreateAsync(null,storage+(local?"-local":""),options);
            if(closing)return;
            environment=env;
            environment.BrowserProcessExited+=(s,e)=>drained.TrySetResult(true);
            stage="controller";
            await view.EnsureCoreWebView2Async(env);
            if(closing)return;
            stage="settings";
            core=view.CoreWebView2;
            guarded=guarded||checkFocus&&FocusGuard.Read()!="clear";
            core.IsMuted=guarded||userMuted;
            stage="script";
            await core.AddScriptToExecuteOnDocumentCreatedAsync("document.addEventListener('loadedmetadata',e=>{if(e.target instanceof HTMLMediaElement)e.target.volume=0.25},true)");
            if(closing)return;
            Report(new {ready=true}); // WebView ready; only advancing media samples count as playback.
            stage="navigation";
            string document=direct?(local?address+"/player":"https://pocket.invalid/music"):null;
            string source=address;
            if(direct&&!local){
                try{source=await WebSurface.ResolveMusic(address,proxy);}
                catch{
                    if(!closing)Report(new {error="source"});
                    return;
                }
                if(closing)return;
            }
            WebSurface.Protect(core,local?address:null,document,source);
            core.NewWindowRequested+=(s,e)=>e.Handled=true;
            core.NavigationStarting+=(s,e)=>{
                if(direct){e.Cancel=e.Uri!=document;return;}
                Uri u;
                if(!Uri.TryCreate(e.Uri,UriKind.Absolute,out u)||u.Scheme!="https"||u.Host!="player.bilibili.com"||
                   !u.IsDefaultPort||u.AbsolutePath!="/player.html")e.Cancel=true;
            };
            core.NavigationCompleted+=(s,e)=>{
                if(!e.IsSuccess&&!closing){Report(new { error="navigation" });}
            };
            core.ProcessFailed+=(s,e)=>{if(!closing){Report(new {error="runtime"});}};
            opened=DateTime.UtcNow;
            core.Navigate(document??address);
            clock.Start();
        }catch(Exception ex){
            if(!closing){
                Report(new {error="webview",stage=stage,code=ex.GetBaseException().HResult.ToString("X8")});
                Close();
            }
        }
    }
    async void Command(string op){
        if(closing)return;
        if(op=="close"){Close();return;}
        if(op=="guard-mute"||op=="guard-release"){
            guarded=op=="guard-mute";checkFocus=guarded;
            if(core!=null)core.IsMuted=guarded||userMuted;
            return;
        }
        if(core==null)return;
        try{
            if(op=="mute"||op=="sound"){
                userMuted=op=="mute";core.IsMuted=guarded||userMuted;

                if(!core.IsMuted)await core.ExecuteScriptAsync("document.querySelectorAll('video,audio').forEach(v=>v.muted=false)");
            }else{
                string js;
                switch(op){
                  case "play":paused=false;opened=DateTime.UtcNow;js="v.play().catch(()=>{})";break;
                  case "pause":paused=true;js="v.pause()";break;
                  default:return;
                }
                await core.ExecuteScriptAsync("(()=>{const v=document.querySelector('video,audio');if(v){"+js+"}})()");
            }
            Sample();
        }catch{if(!closing)Report(new {error="runtime"});}
    }
    public sealed class Media {
        public double duration {get;set;} public string title {get;set;}
        public double seconds {get;set;} public double volume {get;set;}
        public int width {get;set;} public int height {get;set;} public int frames {get;set;}
        public bool paused {get;set;} public bool muted {get;set;} public bool ended {get;set;}
    }
    async void Sample(){
        if(core==null||busy||closing)return;
        busy=true;
        try{
            string raw=await core.ExecuteScriptAsync(@"(()=>{const v=document.querySelector('video,audio');if(!v)return null;if(v.error)return {width:-1};
              return {seconds:v.currentTime,duration:Number.isFinite(v.duration)?v.duration:0,title:document.title.slice(0,120),width:v.videoWidth||(v.readyState>=2?1:0),height:v.videoHeight||0,
                frames:v.getVideoPlaybackQuality?.().totalVideoFrames||0,paused:v.paused,muted:v.muted,volume:v.volume,ended:v.ended}})()");
            if(closing)return;
            var m=json.Deserialize<Media>(raw);
            if(m!=null&&m.width<0){clock.Stop();Report(new {error="no-media"});return;}
            if(m==null||m.width==0){
                if(!paused&&(DateTime.UtcNow-opened).TotalSeconds>12){clock.Stop();Report(new {error="no-media"});}
                return;
            }
            if(direct&&!local&&m.duration>0&&m.duration<=35){clock.Stop();Report(new {error="no-media"});return;}
            if(!observed){
                observed=true;
                await core.ExecuteScriptAsync("document.querySelectorAll('video,audio').forEach(v=>{v.volume="+volume+"/100;v.muted=false;"+(paused?"v.pause()":"if(v.paused&&!v.ended)v.play().catch(()=>{})")+"})");
                if(closing)return;
            }
            bool audio=core.IsDocumentPlayingAudio&&!core.IsMuted&&!m.muted&&m.volume>0;
            Report(new {seconds=m.seconds,duration=m.duration,title=m.title,frames=m.frames,width=m.width,height=m.height,volume=m.volume,paused=m.paused||WindowState==FormWindowState.Minimized,
                muted=m.muted||core.IsMuted,audio=audio,compact=true,ended=m.ended,browser=core.BrowserProcessId});
        }catch{if(!closing)Report(new {error="runtime"});}
        finally{busy=false;}
    }
}
