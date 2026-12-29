using System;
using System.Drawing;
using System.IO;
using System.Drawing.Imaging;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using System.Text.RegularExpressions;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

// Bilibili-only player. Only the video viewport can be read.
sealed class PocketPlayer : Form {
    readonly WebView2 view = new WebView2();
    readonly FlowLayoutPanel bar = new FlowLayoutPanel();
    readonly Label status = new Label();
    readonly Timer clock = new Timer { Interval = 950 };
    readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = 410000 };
    readonly string address, storage, proxy;
    readonly Button play, mute, zoom, co, snap;
    bool active;
    CoreWebView2 core;
    bool compact, busy, closing, observed, released;
    readonly TaskCompletionSource<bool> drained = new TaskCompletionSource<bool>();
    CoreWebView2Environment environment;
    [System.Runtime.InteropServices.DllImport("user32.dll")]
    static extern bool SetProcessDPIAware();
    int volume = 25,phoneX,phoneWidth;
    DateTime opened = DateTime.UtcNow;
    protected override bool ShowWithoutActivation { get { return true; } }

    [STAThread] static void Main(string[] args) {
        int part;
        if ((args.Length != 4 && !(args.Length==5 && args[4]=="music")) || !Regex.IsMatch(args[0], @"\ABV[0-9a-zA-Z]{10}\z") ||
            !int.TryParse(args[1], out part) || part < 1 || part > 10000 || !Path.IsPathRooted(args[2])) return;
        SetProcessDPIAware();
        Console.SetOut(new StreamWriter(Console.OpenStandardOutput(),new UTF8Encoding(false)){AutoFlush=true});
        Console.SetIn(new StreamReader(Console.OpenStandardInput(),Encoding.UTF8));
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new PocketPlayer(args[0],part,args[2],args[3],args.Length==5));
    }
    Button ActionButton(string text,string action,int width) {
        var b = new Button { Text=text, Width=width, Height=30, FlatStyle=FlatStyle.Flat,
            BackColor=Color.FromArgb(60,53,91), ForeColor=Color.White, Margin=new Padding(1,4,2,0), Cursor=Cursors.Hand };
        b.FlatAppearance.BorderSize=0;
        b.Click += delegate { Command(action); };
        bar.Controls.Add(b);
        return b;
    }
    PocketPlayer(string bv,int part,string data,string gateway,bool music) {
        proxy=gateway;
        storage=data;
        address="https://player.bilibili.com/player.html?bvid="+bv+"&p="+part+"&autoplay=1&muted=0&danmaku=0&refer=0";
        Text="口袋手机  ·  B 站   "+bv+"   P"+part;
        Font=new Font("Microsoft YaHei UI",9);
        BackColor=Color.FromArgb(30,26,49);
        StartPosition=FormStartPosition.Manual;
        MinimumSize=new Size(436,296);
        bar.Dock=DockStyle.Bottom; bar.Height=44; bar.Padding=new Padding(6,2,0,0);bar.WrapContents=false;
        play=ActionButton("暂停","toggle",48);
        mute=ActionButton("静音","mute",58);
        var level=new TrackBar {Minimum=0,Maximum=100,Value=volume,Width=54,Height=33,TickStyle=TickStyle.None,AccessibleName="音量",Margin=new Padding(2,7,2,0)};
        level.Scroll+=delegate {volume=level.Value;Command("level");};
        bar.Controls.Add(level);
        zoom=ActionButton("小窗","zoom",54);
        co=ActionButton("主动陪看","cowatch",82);
        snap=ActionButton("抓拍","capture",48);
        ActionButton("关闭","close",46);
        status.AutoSize=true;status.ForeColor=Color.FromArgb(206,194,255);
        status.Margin=new Padding(9,10,0,0);status.Text="正在连接 B 站…";bar.Controls.Add(status);
        view.Dock=DockStyle.Fill;view.DefaultBackgroundColor=BackColor;
        Controls.Add(view);Controls.Add(bar);
        if(music){
            // Keep playback in a separate, restricted WebView. Only the handset owns its controls.
            ShowInTaskbar=false;FormBorderStyle=FormBorderStyle.None;Opacity=0;
            Size=new Size(440,300);Location=new Point(-10000,-10000);
        }else SizePlayer(true);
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
        DockVideo();
    }
    void DockVideo(){
        if(phoneWidth<1||WindowState!=FormWindowState.Normal)return;
        var a=Screen.FromControl(this).WorkingArea;
        if(phoneX>=a.Right||phoneX+phoneWidth<=a.Left)return;
        int left=phoneX-a.Left-16,right=a.Right-phoneX-phoneWidth-16;
        if(Math.Max(left,right)<Width&&Math.Max(left,right)>=MinimumSize.Width){
            Width=Math.Max(left,right);Height=Width*9/16+bar.Height+40;
        }
        Left=right>=Width?phoneX+phoneWidth+12:Math.Max(a.Left,phoneX-Width-12);
        Top=Math.Max(a.Top,Math.Min(Top,a.Bottom-Height));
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
            var env=await CoreWebView2Environment.CreateAsync(null,storage,WebSurface.Options(proxy));
            if(closing)return;
            await view.EnsureCoreWebView2Async(env);
            if(closing)return;
            environment=env;
            environment.BrowserProcessExited+=(s,e)=>drained.TrySetResult(true);
            core=view.CoreWebView2;
            WebSurface.Protect(core);
            core.NewWindowRequested+=(s,e)=>e.Handled=true;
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
            Report(new {ready=true});
            clock.Start();
        }catch{if(!closing){status.Text="请检查 WebView2 运行时";Report(new {error="webview"});Close();}}
    }
    async void Command(string op){
        if(closing)return;
        if(op=="close"){Close();return;}
        if(op=="zoom"&&WindowState!=FormWindowState.Minimized){compact=!compact;SizePlayer(false);return;}
        if(op.StartsWith("dock:")){
            var parts=op.Substring(5).Split(',');
            if(parts.Length==2&&int.TryParse(parts[0],out phoneX)&&int.TryParse(parts[1],out phoneWidth))DockVideo();
            return;
        }
        if(op=="capture"){snap.Enabled=false;Report(new {capture=true});return;}
        if(op=="saved"||op=="missed"){
            snap.Text=op=="saved"?"已存":"重试";
            await Task.Delay(1300);
            if(!closing){snap.Text="抓拍";snap.Enabled=true;}
            return;
        }
        if(op=="cowatch"){Report(new {cowatch=!active});return;}
        if(op=="active"||op=="quiet"){
            active=op=="active";co.Text=active?"安静播放":"主动陪看";
            co.BackColor=active?Color.FromArgb(104,80,177):Color.FromArgb(60,53,91);
            return;
        }
        if(op.StartsWith("sample:")){
            string id=op.Substring(7);
            try{
                if(!active||!observed||WindowState==FormWindowState.Minimized)throw new InvalidOperationException();
                var result=await WebSurface.Frame(core,id,true);
                if(active&&!closing)Report(result);
            }catch{Report(new {request=id,error="unavailable"});}
            return;
        }
        if(op.StartsWith("watch:")){await Watch(op.Substring(6));return;}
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
    // One immediate question, independent of the continuous sampling budget.
    async Task Watch(string request){
        if(!Regex.IsMatch(request,"^[0-9a-f-]{36}$"))return;
        try{
            if(core==null||!observed||closing)throw new InvalidOperationException();
            string raw=await core.ExecuteScriptAsync(@"(()=>{const v=document.querySelector('video');
              if(!v||v.readyState<2||!v.videoWidth)return null;
              const r=v.getBoundingClientRect();
              const canvas=document.createElement('canvas');
              const k=Math.min(1,1120/v.videoWidth,720/v.videoHeight);
              canvas.width=Math.round(v.videoWidth*k);canvas.height=Math.round(v.videoHeight*k);
              let data='';
              try{canvas.getContext('2d').drawImage(v,0,0,canvas.width,canvas.height);
                for(const q of [.88,.73,.55]){data=canvas.toDataURL('image/jpeg',q).split(',')[1];if(data.length<350000)break;}
              }catch{data=''}
              return {seconds:v.currentTime,x:r.x/innerWidth,y:r.y/innerHeight,w:r.width/innerWidth,h:r.height/innerHeight,
                  jpeg:data.length<350000?data:''}})()");
            var shot=json.Deserialize<Frame>(raw);
            if(shot==null||closing)throw new InvalidOperationException();
            string source="video";
            if(String.IsNullOrEmpty(shot.jpeg)){
                if(shot.w<=0||shot.h<=0||WindowState==FormWindowState.Minimized)throw new InvalidOperationException();
                source="player";
                using(var stream=new MemoryStream()){
                    await core.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,stream);
                    if(closing)return;
                    stream.Position=0;
                    using(var im=Image.FromStream(stream)){
                        var rect=Rectangle.Intersect(new Rectangle(0,0,im.Width,im.Height),new Rectangle(
                            (int)(shot.x*im.Width),(int)(shot.y*im.Height),(int)(shot.w*im.Width),(int)(shot.h*im.Height)));
                        if(rect.Width<120||rect.Height<64)throw new InvalidOperationException();
                        double k=Math.Min(1,Math.Min(1120.0/rect.Width,720.0/rect.Height));
                        using(var bitmap=new Bitmap((int)(rect.Width*k),(int)(rect.Height*k)))
                        using(var buffer=new MemoryStream()){
                            using(var g=Graphics.FromImage(bitmap))g.DrawImage(im,new Rectangle(0,0,bitmap.Width,bitmap.Height),rect,GraphicsUnit.Pixel);
                            bitmap.Save(buffer,ImageFormat.Jpeg);
                            if(buffer.Length>262144)throw new InvalidOperationException();
                            shot.jpeg=Convert.ToBase64String(buffer.GetBuffer(),0,(int)buffer.Length);
                        }
                    }
                }
            }
            Report(new {request=request,seconds=shot.seconds,jpeg=shot.jpeg,source=source});
        }catch{Report(new {request=request,error="unavailable"});}
    }
    public sealed class Frame {
        public double seconds {get;set;} public string jpeg {get;set;}
        public double x {get;set;} public double y {get;set;} public double w {get;set;} public double h {get;set;}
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
            string raw=await core.ExecuteScriptAsync(@"(()=>{const v=document.querySelector('video');if(!v)return null;
              return {seconds:v.currentTime,duration:Number.isFinite(v.duration)?v.duration:0,title:document.title.slice(0,120),width:v.videoWidth,height:v.videoHeight,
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
            Report(new {seconds=m.seconds,duration=m.duration,title=m.title,frames=m.frames,width=m.width,height=m.height,volume=m.volume,paused=m.paused||WindowState==FormWindowState.Minimized,
                muted=m.muted||core.IsMuted,audio=audio,compact=compact,ended=m.ended,browser=core.BrowserProcessId});
        }catch{if(!closing)status.Text="正在等待播放…";}
        finally{busy=false;}
    }
}
