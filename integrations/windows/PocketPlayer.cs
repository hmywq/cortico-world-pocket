using System;
using System.Drawing;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using System.Text.RegularExpressions;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

// A single WebView2 controller, no IPC port, no account access, no screen or media capture.
sealed class PocketPlayer : Form {
    readonly WebView2 view = new WebView2();
    readonly FlowLayoutPanel bar = new FlowLayoutPanel();
    readonly Label status = new Label();
    readonly Timer clock = new Timer { Interval = 950 };
    readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 2048 };
    readonly string address, storage;
    readonly Button play, mute, zoom;
    CoreWebView2 core;
    bool compact, busy, closing, observed, released;
    readonly TaskCompletionSource<bool> drained = new TaskCompletionSource<bool>();
    CoreWebView2Environment environment;
    [System.Runtime.InteropServices.DllImport("user32.dll")]
    static extern bool SetProcessDPIAware();
    int volume = 25;
    DateTime opened = DateTime.UtcNow;
    protected override bool ShowWithoutActivation { get { return true; } }

    [STAThread] static void Main(string[] args) {
        int part;
        if (args.Length != 3 || !Regex.IsMatch(args[0], @"\ABV[0-9a-zA-Z]{10}\z") ||
            !int.TryParse(args[1], out part) || part < 1 || part > 10000 || !Path.IsPathRooted(args[2])) return;
        SetProcessDPIAware();
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new PocketPlayer(args[0],part,args[2]));
    }
    Button ActionButton(string text,string action,int width) {
        var b = new Button { Text=text, Width=width, Height=30, FlatStyle=FlatStyle.Flat,
            BackColor=Color.FromArgb(60,53,91), ForeColor=Color.White, Margin=new Padding(3,4,3,0), Cursor=Cursors.Hand };
        b.FlatAppearance.BorderSize=0;
        b.Click += delegate { Command(action); };
        bar.Controls.Add(b);
        return b;
    }
    PocketPlayer(string bv,int part,string data) {
        storage=data;
        address="https://player.bilibili.com/player.html?bvid="+bv+"&p="+part+"&autoplay=1&muted=0&danmaku=0&refer=0";
        Text="星璃陪你看  ·  B 站   "+bv+"   P"+part;
        Font=new Font("Microsoft YaHei UI",9);
        BackColor=Color.FromArgb(30,26,49);
        StartPosition=FormStartPosition.Manual;
        MinimumSize=new Size(418,296);
        bar.Dock=DockStyle.Bottom; bar.Height=44; bar.Padding=new Padding(6,2,0,0);bar.WrapContents=false;
        play=ActionButton("暂停","toggle",54);
        mute=ActionButton("静音","mute",58);
        var level=new TrackBar {Minimum=0,Maximum=100,Value=volume,Width=90,Height=33,TickStyle=TickStyle.None,AccessibleName="音量",Margin=new Padding(2,7,2,0)};
        level.Scroll+=delegate {volume=level.Value;Command("level");};
        bar.Controls.Add(level);
        zoom=ActionButton("小窗","zoom",54);
        ActionButton("关闭","close",54);
        status.AutoSize=true;status.ForeColor=Color.FromArgb(206,194,255);
        status.Margin=new Padding(9,10,0,0);status.Text="正在连接 B 站…";bar.Controls.Add(status);
        view.Dock=DockStyle.Fill;view.DefaultBackgroundColor=BackColor;
        Controls.Add(view);Controls.Add(bar);
        SizePlayer(true);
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
    void SizePlayer(bool first) {
        var a=Screen.FromControl(this).WorkingArea;
        int w=compact?440:Math.Min(880,Math.Min(a.Width-52,(a.Height-140)*16/9));
        if(WindowState==FormWindowState.Minimized)return;
        if(WindowState==FormWindowState.Maximized)WindowState=FormWindowState.Normal;
        ClientSize=new Size(w,w*9/16+bar.Height);
        Left=first?a.Left+Math.Max(12,(a.Width-Width)/3):Math.Max(a.Left,Math.Min(Left,a.Right-Width));
        Top=first?a.Top+Math.Max(12,(a.Height-Height)/3):Math.Max(a.Top,Math.Min(Top,a.Bottom-Height));
        zoom.Text=compact?"展开":"小窗";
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
        try{
            var env=await CoreWebView2Environment.CreateAsync(null,storage);
            if(closing)return;
            await view.EnsureCoreWebView2Async(env);
            if(closing)return;
            environment=env;
            environment.BrowserProcessExited+=(s,e)=>drained.TrySetResult(true);
            core=view.CoreWebView2;
            core.Settings.AreDevToolsEnabled=false;
            core.Settings.AreHostObjectsAllowed=false;
            core.Settings.IsWebMessageEnabled=false;
            core.Settings.IsPasswordAutosaveEnabled=false;
            core.Settings.IsGeneralAutofillEnabled=false;
            core.Settings.AreDefaultContextMenusEnabled=false;
            core.Settings.AreDefaultScriptDialogsEnabled=false;
            core.NewWindowRequested+=(s,e)=>e.Handled=true;
            core.PermissionRequested+=(s,e)=>e.State=CoreWebView2PermissionState.Deny;
            core.DownloadStarting+=(s,e)=>e.Cancel=true;
            core.NavigationStarting+=(s,e)=>{
                Uri u;
                if(!Uri.TryCreate(e.Uri,UriKind.Absolute,out u)||u.Scheme!="https"||u.Host!="player.bilibili.com"||
                   !u.IsDefaultPort||u.AbsolutePath!="/player.html")e.Cancel=true;
            };
            core.NavigationCompleted+=(s,e)=>{
                if(!e.IsSuccess&&!closing){status.Text="未能连接，检查网络";Report(new { error="navigation" });}
            };
            core.ProcessFailed+=(s,e)=>{if(!closing){status.Text="播放组件异常";Report(new {error="runtime"});}};
            await core.AddScriptToExecuteOnDocumentCreatedAsync("document.addEventListener('loadedmetadata',e=>{if(e.target instanceof HTMLVideoElement)e.target.volume=0.25},true)");
            if(closing)return;
            core.Navigate(address);
            clock.Start();
        }catch{if(!closing){status.Text="请检查 WebView2 运行时";Report(new {error="webview"});Close();}}
    }
    async void Command(string op){
        if(closing)return;
        if(op=="close"){Close();return;}
        if(op=="zoom"&&WindowState!=FormWindowState.Minimized){compact=!compact;SizePlayer(false);return;}
        if(core==null)return;
        try{
            if(op=="mute"||op=="sound"){
                core.IsMuted=op=="mute"&&mute.Text!="开声音";
                mute.Text=core.IsMuted?"开声音":"静音";
                if(!core.IsMuted)await core.ExecuteScriptAsync("document.querySelectorAll('video').forEach(v=>v.muted=false)");
            }else{
                string js;
                switch(op){
                  case "toggle":js="v.paused?v.play().catch(()=>{}):v.pause()";break;
                  case "play":js="v.play().catch(()=>{})";break;
                  case "pause":js="v.pause()";break;
                  case "level":js="v.volume="+volume+"/100";break;
                  default:return;
                }
                await core.ExecuteScriptAsync("(()=>{const v=document.querySelector('video');if(v){"+js+"}})()");
            }
            Sample();
        }catch{if(!closing)status.Text="请使用播放器控件";}
    }
    public sealed class Media {
        public double seconds {get;set;} public double volume {get;set;}
        public int width {get;set;} public int height {get;set;} public int frames {get;set;}
        public bool paused {get;set;} public bool muted {get;set;} public bool ended {get;set;}
    }
    async void Sample(){
        if(core==null||busy||closing)return;
        busy=true;
        try{
            string raw=await core.ExecuteScriptAsync(@"(()=>{const v=document.querySelector('video');if(!v)return null;
              return {seconds:v.currentTime,width:v.videoWidth,height:v.videoHeight,
                frames:v.getVideoPlaybackQuality().totalVideoFrames,paused:v.paused,muted:v.muted,volume:v.volume,ended:v.ended}})()");
            if(closing)return;
            var m=json.Deserialize<Media>(raw);
            if(m==null||m.width==0){
                if((DateTime.UtcNow-opened).TotalSeconds>12){status.Text="请点画面播放，或检查视频权限";Report(new {error="no-media"});}
                return;
            }
            if(!observed){
                observed=true;
                await core.ExecuteScriptAsync("document.querySelectorAll('video').forEach(v=>{v.volume="+volume+"/100;v.muted=false})");
                if(closing)return;
            }
            bool audio=core.IsDocumentPlayingAudio&&!core.IsMuted&&!m.muted&&m.volume>0;
            play.Text=m.paused?"播放":"暂停";mute.Text=core.IsMuted||m.muted?"开声音":"静音";
            status.Text=m.ended?"已播完":m.paused?"已暂停":m.height+"p  ·  "+(audio?"有声":core.IsMuted||m.muted?"静音":"播放中");
            Report(new {seconds=m.seconds,frames=m.frames,width=m.width,height=m.height,volume=m.volume,paused=m.paused,
                muted=m.muted||core.IsMuted,audio=audio,compact=compact,ended=m.ended,browser=core.BrowserProcessId});
        }catch{if(!closing)status.Text="正在等待播放…";}
        finally{busy=false;}
    }
}
