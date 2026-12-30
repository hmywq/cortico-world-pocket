using System;
using System.IO;
using System.Text.RegularExpressions;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

sealed partial class EdgeBrowser : Panel {
    public sealed class ActionData {
        public string kind {get;set;} public string url {get;set;} public string q {get;set;}
        public bool canSwap {get;set;} public bool original {get;set;}
        public int id {get;set;} public int page {get;set;}
        public string screen {get;set;} public string badge {get;set;} public string key {get;set;}
        public string seat {get;set;} public string nick {get;set;} public string partner {get;set;}
        public double seconds {get;set;} public double rate {get;set;} public string op {get;set;}
        public bool on {get;set;} public bool submit {get;set;} public string direction {get;set;}
    }
    public sealed class Message {
        public string type {get;set;} public string ticket {get;set;}
        public bool saved {get;set;} public bool error {get;set;}
        public string mode {get;set;} public bool enabled {get;set;} public string proxy {get;set;} public ActionData action {get;set;}
    }
    readonly JavaScriptSerializer json=new JavaScriptSerializer {MaxJsonLength=7000000};
    readonly WebView2 view=new WebView2();
    static readonly Color ink=Color.FromArgb(247,245,255),violet=Color.FromArgb(89,61,164);
    readonly FlowLayoutPanel strip=new FlowLayoutPanel();
    readonly Panel address=new Panel();
    readonly System.Windows.Forms.Timer clock=new System.Windows.Forms.Timer {Interval=650};
    readonly Label site=new Label();
    readonly Button star=new Button(),swap=new Button();
    bool saved;
    int pageVersion;
    readonly Action<string> resize;
    readonly Action<object> send;
    readonly Action leave;
    readonly Button mode,play,sound,snap;
    string warning;
    ulong navigating;
    bool douyin;
    readonly string code,storage;
    readonly PocketPhone phone;
    readonly CancellationTokenSource life=new CancellationTokenSource();
    readonly TaskCompletionSource<bool> drained=new TaskCompletionSource<bool>();
    CoreWebView2Environment env;
    CoreWebView2 core;
    bool active,hasMedia,reading,busy,disposed;
    int generation,context;
    string current;
    string mobileUA,normalUA;
    bool player;
    void UserAgent(string url){
        string host=new Uri(url).IdnHost.TrimEnd('.');
        douyin=CleanPage(url);
        player=host=="player.bilibili.com";
        view.DefaultBackgroundColor=player||douyin?BackColor:Color.White;
        // The mobile Douyin homepage is only an app download page.
        core.Settings.UserAgent=player||douyin||host=="www.bilibili.com"&&swap.Visible?normalUA:mobileUA;
    }
    public readonly bool Visual;
    public Task Closed {get{return drained.Task;}}
    public EdgeBrowser(PocketPhone owner,Panel host,string folder,bool visual,Action<object> report,Action exit,Action<string> shape){
        phone=owner;resize=shape;storage=folder;Visual=visual;send=report;leave=exit;
        code=File.ReadAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"edge.js"),System.Text.Encoding.UTF8);
        Dock=DockStyle.Fill;BackColor=Color.FromArgb(22,18,42);
        strip.Dock=DockStyle.Bottom;strip.Height=43;strip.WrapContents=false;
        strip.SizeChanged+=delegate{SizeButtons();};
        strip.Padding=new Padding(2,3,0,0);
        strip.Paint+=Glass;address.Paint+=Glass;
        Add("返回",42,()=>{if(core!=null&&!Special&&core.CanGoBack)core.GoBack();else leave();});
        mode=Add("观看模式",64,Choose);
        play=Add("播放",42,()=>Toggle());
        sound=Add("开声",42,()=>Sound());
        snap=Add("抓拍",44,()=>{snap.Enabled=false;send(new {type="edge-snap"});});
        Add("退出",42,leave);
        address.Dock=DockStyle.Top;
        site.Dock=DockStyle.Fill;site.Padding=new Padding(9,0,5,0);
        site.ForeColor=ink;site.BackColor=Color.Transparent;site.AutoEllipsis=true;site.TextAlign=ContentAlignment.MiddleLeft;
        site.Text="正在打开网页…";site.UseMnemonic=false;
        view.Dock=DockStyle.Fill;view.DefaultBackgroundColor=BackColor;
        view.AllowExternalDrop=false;
        star.Dock=DockStyle.Right;star.Width=88;star.Text="☆ 收藏";star.FlatStyle=FlatStyle.Flat;
        star.FlatAppearance.BorderSize=0;star.Cursor=Cursors.Hand;star.ForeColor=site.ForeColor;
        star.Visible=!visual;star.Enabled=false;star.TabStop=true;
        star.Click+=delegate{star.Enabled=false;send(new {type="edge-bookmark",saved=saved});};
        swap.Text="原站";swap.Visible=false;swap.Dock=DockStyle.Right;swap.Width=68;
        swap.FlatStyle=FlatStyle.Flat;swap.FlatAppearance.BorderSize=0;swap.ForeColor=ink;
        swap.AccessibleName="切换纯净或原站播放";
        Frost(star);Frost(swap);star.Paint+=Inactive;swap.Paint+=Inactive;
        swap.Click+=delegate{swap.Enabled=false;send(new {type="edge-swap"});};
        address.Controls.Add(site);address.Controls.Add(swap);address.Controls.Add(star);
        Controls.Add(view);Controls.Add(address);Controls.Add(strip);
        host.Controls.Add(this);host.Visible=true;host.BringToFront();
        SetupCinema();Playback();
        clock.Tick+=delegate{Sample();};
        LayoutBars(owner.PhoneDpi);SetMode("quiet");NoVideo();
    }
    static void Glass(object sender,PaintEventArgs e){
        var r=((Panel)sender).ClientRectangle;
        if(r.Width<1||r.Height<1)return;
        using(var brush=new LinearGradientBrush(r,Color.FromArgb(53,43,89),Color.FromArgb(22,20,46),18f))
            e.Graphics.FillRectangle(brush,r);
        e.Graphics.DrawLine(Pens.SlateBlue,0,0,r.Width,0);
    }
    static void Frost(Button b){
        b.UseVisualStyleBackColor=false;b.BackColor=Color.FromArgb(24,255,255,255);
        b.FlatAppearance.MouseOverBackColor=Color.FromArgb(84,68,129);
        b.FlatAppearance.MouseDownBackColor=violet;b.Cursor=Cursors.Hand;
    }
    static void Inactive(object sender,PaintEventArgs e){
        var b=(Button)sender;
        if(b.Enabled)return;
        e.Graphics.Clear(Color.FromArgb(42,37,70));
        TextRenderer.DrawText(e.Graphics,b.Text,b.Font,b.ClientRectangle,Color.FromArgb(194,189,216),
            TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter|TextFormatFlags.NoPrefix);
    }
    public void LayoutBars(int dpi){
        double k=Math.Min(dpi/96.0,Math.Max(.85,phone.Width/340.0));
        address.Height=(int)((Visual?24:36)*k);
        star.Width=(int)(84*k);swap.Width=(int)(62*k);strip.Height=(int)(43*k);
        foreach(Button b in strip.Controls)b.Height=strip.Height-10;
        strip.Invalidate();address.Invalidate();
    }
    Button Add(string label,int w,Action fn){
        var b=new Button {Text=label,Width=w,Height=32,FlatStyle=FlatStyle.Flat,Margin=new Padding(0,2,1,0),
          ForeColor=ink,TabStop=true};
        Frost(b);b.Paint+=Inactive;
        b.FlatAppearance.BorderSize=0;b.Click+=delegate{if(!disposed){send(new {type="user-touch"});fn();}};
        strip.Controls.Add(b);return b;
    }
    public async void Saved(bool error){
        if(disposed)return;
        snap.Text=error?"重试":"已存";
        await Task.Delay(1300);
        if(!disposed){snap.Text="抓拍";snap.Enabled=!douyin&&warning==null;}
    }
    public void SetStar(bool on,bool error){
        if(disposed||Visual||douyin)return;
        if(!error)saved=on;
        star.Text=error?"重试收藏":saved?"★ 已收藏":"☆ 收藏";
        Frost(star);star.ForeColor=saved?Color.FromArgb(255,217,144):ink;
        star.Enabled=warning==null;
    }
    async void PageChanged(bool loaded){
        if(disposed||Visual)return;
        int version=++pageVersion;
        star.Enabled=false;star.Text="☆ 收藏";star.BackColor=strip.BackColor;
        if(!loaded||!CanRead()){send(new {type="edge-page"});return;}
        Dictionary<string,object> data=null;
        try{data=await Evaluate(new ActionData {kind="bookmark"});}catch{}
        if(version==pageVersion&&!disposed)send(new {type="edge-page",data=data});
    }
    async Task Start(string proxy){
        env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(storage,Visual?"public-preview":"mobile"),WebSurface.Options(proxy));
        if(disposed)return;
        env.BrowserProcessExited+=(s,e)=>drained.TrySetResult(true);
        var opts=env.CreateCoreWebView2ControllerOptions();
        opts.IsInPrivateModeEnabled=Visual;
        await view.EnsureCoreWebView2Async(env,opts);
        if(disposed)return;
        core=view.CoreWebView2;
        WebSurface.Protect(core);
        normalUA=core.Settings.UserAgent;
        mobileUA="Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
        core.Settings.IsZoomControlEnabled=false;core.IsMuted=true;
        core.DOMContentLoaded+=(s,e)=>Ready(e);
        core.NavigationStarting+=(s,e)=>{
            if(e.Cancel)return;
            clock.Stop();navigating=e.NavigationId;
            UserAgent(e.Uri);
            generation++;BeginMovie(e.Uri);context=0;warning=null;snap.Enabled=!douyin;NoVideo();PageChanged(false);
            UpdateChrome();
            site.Text=douyin?cleanHint:"  "+new Uri(e.Uri).Host+"  ·  加载中";
        };
        core.SourceChanged+=(s,e)=>{if(!e.IsNewDocument)PageChanged(true);};
        core.NavigationCompleted+=(s,e)=>{
            if(disposed||e.NavigationId!=navigating)return;
            navigating=0;
            if(douyin||CleanPage(core.Source)){site.Text=cleanHint;return;}
            if(e.IsSuccess&&!Visual)clock.Start();
            PageChanged(e.IsSuccess);
            if(!e.IsSuccess&&Movie){Rescue("页面未打开，请切换");return;}
            if(warning!=null){site.Text=warning;return;}
            if(e.IsSuccess)site.Text=Special?badge:"  "+new Uri(core.Source).Host+(Visual?"  ·  公开预览":"  ·  手机浏览");
            else site.Text="  未打开网页，请检查连接或访问权限";
        };
        core.NewWindowRequested+=(s,e)=>{
            e.Handled=true;
            if(!Visual&&e.IsUserInitiated&&WebSurface.Public(e.Uri))core.Navigate(e.Uri);
        };
        core.ProcessFailed+=(s,e)=>{if(!disposed){NoVideo();site.Text="  网页进程意外结束，请重新打开";}};
        if(Visual)core.WebResourceRequested+=(s,e)=>{
            if(e.Request.Method!="GET"&&e.Request.Method!="HEAD")
                e.Response=env.CreateWebResourceResponse(null,403,"Blocked","");
        };
    }
    void SizeButtons(){
        int units=douyin?4:hasMedia?7:active?5:3;
        int unit=Math.Max(24,(strip.ClientSize.Width-10)/units);
        foreach(Button b in strip.Controls)b.Width=b==mode||b==fallback?2*unit:unit;
    }
    void VideoButtons(){
        play.Visible=sound.Visible=hasMedia;
        lamp.Visible=!douyin&&hasMedia;
        mode.Visible=!douyin&&hasMedia;
        SizeButtons();
    }
    void NoVideo(){
        if(hasMedia)send(new {type="edge-media"});
        hasMedia=false;mode.Enabled=active;play.Enabled=sound.Enabled=false;
        VideoButtons();
    }
    async Task Navigate(string url,CancellationToken token){
        if(!WebSurface.Public(url))throw new InvalidOperationException();
        var loaded=new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        // A public site may replace its landing URL while the first document is loading.
        ulong navigation=0;
        EventHandler<CoreWebView2NavigationStartingEventArgs> start=(s,e)=>{if(!e.Cancel)navigation=e.NavigationId;};
        EventHandler<CoreWebView2NavigationCompletedEventArgs> handler=async(s,e)=>{
            if(e.WebErrorStatus==CoreWebView2WebErrorStatus.OperationCanceled){
                await Task.Delay(450);
                if(disposed||e.NavigationId!=navigation)return;
            }
            if(e.NavigationId==navigation){
                if(!e.IsSuccess)send(new {type="edge-error",stage="navigate",reason=e.WebErrorStatus.ToString(),number=e.HttpStatusCode});
                loaded.TrySetResult(e.IsSuccess);
            }
        };
        core.NavigationStarting+=start;
        core.NavigationCompleted+=handler;
        try{
            UserAgent(url);core.Navigate(url);
            if(!Visual&&(player||douyin||Regex.IsMatch(url,@"^https://(?:www|m)\.bilibili\.com/video/"))){
                await Task.WhenAny(loaded.Task,Task.Delay(900,token));token.ThrowIfCancellationRequested();return;
            }
            using(token.Register(()=>loaded.TrySetCanceled())){
                if(!await loaded.Task)throw new InvalidOperationException();
            }
            if(!Movie&&!douyin)await Task.Delay(350,token);
        }finally{if(!disposed){core.NavigationStarting-=start;core.NavigationCompleted-=handler;}}
    }
    // No page script gets a reference to the shell, a pipe, or the element map.
    async Task<Dictionary<string,object>> Evaluate(ActionData a){
        if(!CanRead())throw new InvalidOperationException();
        int start=generation;
        if(context==0){
            var tree=json.Deserialize<dynamic>(await core.CallDevToolsProtocolMethodAsync("Page.getFrameTree","{}"));
            if(!CanRead()||generation!=start)throw new InvalidOperationException();
            string id=tree["frameTree"]["frame"]["id"];
            var isolated=json.Deserialize<dynamic>(await core.CallDevToolsProtocolMethodAsync("Page.createIsolatedWorld",
                json.Serialize(new {frameId=id,worldName="PocketRead"})));
            if(generation!=start||!CanRead())throw new InvalidOperationException();
            context=isolated["executionContextId"];
        }
        string expression=code+"\n("+json.Serialize(a)+")";
        var response=json.Deserialize<Dictionary<string,object>>(await core.CallDevToolsProtocolMethodAsync("Runtime.evaluate",
            json.Serialize(new {expression=expression,contextId=context,awaitPromise=true,returnByValue=true})));
        if(!CanRead()||generation!=start||response.ContainsKey("exceptionDetails"))throw new InvalidOperationException();
        var result=(Dictionary<string,object>)response["result"];
        return result.ContainsKey("value")?result["value"] as Dictionary<string,object>:null;
    }
    public void Silence(){
        if(!disposed&&core!=null){core.IsMuted=true;sound.Text="开声";}
    }
    async void Sound(){
        if(phone.Quiet){Silence();return;}
        if(!CanRead()||Visual)return;
        try{
            core.IsMuted=!core.IsMuted;
            if(!core.IsMuted)await Transport("sound",0);
            sound.Text=core.IsMuted?"开声":"静音";
        }catch{}
    }
    async void Toggle(){
        if(!CanRead()||Visual)return;
        try{
            if(Duo){CinemaAction(play.Text=="播放"?"resume":"pause");return;}
            await Transport("toggle",0);
            Sample();
        }catch{}
    }
    async void Sample(){
        if(!CanRead()||reading||Visual)return;
        int version=generation;
        reading=true;
        try{
            if(!started&&player)await StartPlayback(version);
            var m=await Evaluate(new ActionData{kind="media",screen=player?screen:null});
            if(m==null||m.ContainsKey("notice")){
                NoVideo();
                if(m!=null){
                    if(star.Enabled)PageChanged(false);
                    warning="需登录或验证 · 可返回或退出";
                    snap.Enabled=false;Rescue(warning);
                }
                if(warning!=null)site.Text=warning;
                return;
            }
            if(warning!=null){warning=null;snap.Enabled=true;PageChanged(true);site.Text=new Uri(core.Source).Host+"  ·  手机浏览";}
            if(!hasMedia){hasMedia=true;mode.Enabled=play.Enabled=sound.Enabled=true;VideoButtons();}
            MediaReady(m);
            play.Text=(bool)m["paused"]?"播放":"暂停";
            if(phone.WindowState==FormWindowState.Minimized)m["paused"]=true;
            m["wide"]=phone.Shape!="portrait";m["browser"]=core.BrowserProcessId;
            if(!(bool)m["paused"])send(new {type="touch"});
            if(Special)MediaStatus(m);
            else if(Movie)site.Text="  "+TimeSpan.FromSeconds(Convert.ToDouble(m["seconds"])).ToString(@"mm\:ss")+" / "+TimeSpan.FromSeconds(Convert.ToDouble(m["duration"])).ToString(@"mm\:ss");
            send(new {type="edge-media",data=m,key=screenKey});
        }catch{if(!disposed&&version==generation)NoVideo();}
        finally{reading=false;}
    }
    public async void Control(string op){
        if(!CanRead()||Visual)return;
        if(op=="sound"||op=="mute"){if(core.IsMuted==(op=="sound"))Sound();return;}
        if(op=="play"||op=="pause"){
            await Transport(op,0);
        }
    }
    public void Cancel(string ticket){if(ticket==current&&!disposed)leave();}
    public async Task<object> Run(Message msg){
        if(busy||disposed)throw new InvalidOperationException();
        busy=true;current=msg.ticket;
        try{
            var a=msg.action;
            if(core==null)await Start(msg.proxy);
            var token=life.Token;token.ThrowIfCancellationRequested();
            if(!CanRead()&&a.kind!="go"&&!Visual)return new {notice=douyin?cleanHint:"请等待页面加载"};
            if(a.kind=="still"&&!Visual&&Visible&&!hasMedia&&WebSurface.Public(core.Source)){
                var check=await Evaluate(new ActionData {kind="bookmark"});
                if(check==null||!check.ContainsKey("url"))throw new InvalidOperationException();
                int v=generation;
                var image=await WebSurface.Capture(core,null);
                if(disposed||generation!=v)throw new InvalidOperationException();
                return new {jpeg=image,seconds=0};
            }
            if(a.kind=="frame"){
                if(!hasMedia||!Visible||(phone.WindowState==FormWindowState.Minimized))throw new InvalidOperationException();
                int version=generation;
                return await WebSurface.Frame(core,msg.ticket,a.on,()=>CanRead()&&version==generation);
            }
            if(a.kind=="go"||Visual){
                screen=a.screen;screenKey=a.key;badge=a.badge;
                guestId=a.seat;nick=a.nick;partner=a.partner;
                swap.Enabled=true;swap.Visible=a.canSwap&&!Visual;
                swap.Text=a.original?"纯净":"原站";
                await Navigate(a.url,token);
            }
            if(douyin||CleanPage(core.Source))return new {notice=cleanHint};
            if(a.kind=="go"&&(player||a.canSwap||Movie)&&!Visual){Sample();return new {wide=phone.Shape!="portrait"};}
            if(a.kind=="wide")resize(a.on?"landscape":"portrait");
            if(a.kind=="back"&&core.CanGoBack){core.GoBack();await Task.Delay(690,token);}
            var result=await Evaluate(a);
            if(result!=null&&result.ContainsKey("card")&&new Uri(core.Source).Host=="m.bilibili.com"){
                site.Text="  正在核对视频和 UP 主…";
                return result;
            }
            if(result==null)throw new InvalidOperationException();
            if(result.ContainsKey("notice")){
                site.Text="  "+(string)result["notice"];
                if(Visual)return new {error=site.Text};
                return result;
            }
            if(Visual){
                string image=await WebSurface.Capture(core,null);
                return new {title=result["title"],pages=result["pages"],jpeg=image,seconds=0};
            }
            if(result.ContainsKey("navigate")){
                await Navigate((string)result["navigate"],token);
                result=await Evaluate(new ActionData {kind="snapshot"});
            }
            if(result==null)throw new InvalidOperationException();
            result["wide"]=phone.Shape!="portrait";
            Sample();
            return result;
        }catch(Exception){
            if(Movie&&!disposed&&msg.action.kind=="go"){Rescue("暂时无法播放");return new {notice="可切换移动页或原站"};}
            if(!douyin||disposed||Visual||msg.action.kind!="go")throw;
            NoVideo();
            site.Text=warning="抖音未打开 · 可换口袋刷刷";
            return new {notice=warning};
        }finally{busy=false;current=null;}
    }
    public void Shutdown(){
        if(disposed)return;
        disposed=true;
        life.Cancel();clock.Stop();clock.Dispose();
        phone.Seat(null,null);
        if(core==null)drained.TrySetResult(true);
        view.Dispose();
        Dispose();
    }
}
