using System;
using System.IO;
using System.Drawing;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

sealed class EdgeBrowser : Panel {
    public sealed class ActionData {
        public string kind {get;set;} public string url {get;set;} public string q {get;set;}
        public bool canSwap {get;set;} public bool original {get;set;}
        public int id {get;set;} public int page {get;set;}
        public bool on {get;set;} public bool submit {get;set;} public string direction {get;set;}
    }
    public sealed class Message {
        public string type {get;set;} public string ticket {get;set;}
        public bool saved {get;set;} public bool error {get;set;}
        public bool enabled {get;set;} public string proxy {get;set;} public ActionData action {get;set;}
    }
    readonly JavaScriptSerializer json=new JavaScriptSerializer {MaxJsonLength=7000000};
    readonly WebView2 view=new WebView2();
    readonly FlowLayoutPanel strip=new FlowLayoutPanel();
    readonly System.Windows.Forms.Timer clock=new System.Windows.Forms.Timer {Interval=650};
    readonly Label site=new Label();
    readonly Button star=new Button(),swap=new Button();
    bool saved;
    int pageVersion;
    readonly Action<string> resize;
    readonly Action<object> send;
    readonly Action leave;
    readonly Button mode,wide,play,sound,snap;
    bool dark;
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
        string host=new Uri(url).Host;
        player=host=="player.bilibili.com";
        // The mobile Douyin homepage is only an app download page.
        core.Settings.UserAgent=player||host=="www.douyin.com"||host=="www.bilibili.com"&&swap.Visible?normalUA:mobileUA;
    }
    public readonly bool Visual;
    public Task Closed {get{return drained.Task;}}
    public EdgeBrowser(PocketPhone owner,Panel host,string folder,bool visual,Action<object> report,Action exit,Action<string> shape){
        phone=owner;resize=shape;storage=folder;Visual=visual;send=report;leave=exit;
        code=File.ReadAllText(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"edge.js"),System.Text.Encoding.UTF8);
        Dock=DockStyle.Fill;BackColor=Color.FromArgb(246,245,253);
        strip.Dock=DockStyle.Bottom;strip.Height=43;strip.WrapContents=false;
        strip.SizeChanged+=delegate{
            int unit=Math.Max(28,(strip.ClientSize.Width-11)/8);
            foreach(Button b in strip.Controls)b.Width=b==mode?2*unit:unit;
        };
        strip.BackColor=Color.FromArgb(243,241,253);strip.Padding=new Padding(2,3,0,0);
        Add("返回",42,()=>{if(core!=null&&core.CanGoBack)core.GoBack();else leave();});
        mode=Add("主动陪看",64,()=>send(new {type="cowatch",enabled=!active}));
        wide=Add("横屏",42,()=>resize("rotate"));
        play=Add("播放",42,()=>Toggle());
        sound=Add("开声",42,()=>Sound());
        snap=Add("抓拍",44,()=>{snap.Enabled=false;send(new {type="edge-snap"});});
        Add("退出",42,leave);
        var address=new Panel {Dock=DockStyle.Top,Height=visual?24:34};
        site.Dock=DockStyle.Fill;site.Padding=new Padding(9,0,5,0);
        site.ForeColor=Color.FromArgb(85,73,125);site.AutoEllipsis=true;site.TextAlign=ContentAlignment.MiddleLeft;
        site.Text="正在打开网页…";site.UseMnemonic=false;
        view.Dock=DockStyle.Fill;view.DefaultBackgroundColor=Color.White;
        view.AllowExternalDrop=false;
        star.Dock=DockStyle.Right;star.Width=88;star.Text="☆ 收藏";star.FlatStyle=FlatStyle.Flat;
        star.FlatAppearance.BorderSize=0;star.Cursor=Cursors.Hand;star.ForeColor=site.ForeColor;
        star.Visible=!visual;star.Enabled=false;star.TabStop=true;
        star.Click+=delegate{star.Enabled=false;send(new {type="edge-bookmark",saved=saved});};
        swap.Text="原站";swap.Visible=false;swap.Dock=DockStyle.Right;swap.Width=68;
        swap.FlatStyle=FlatStyle.Flat;swap.FlatAppearance.BorderSize=0;swap.ForeColor=Color.FromArgb(74,66,135);
        swap.BackColor=Color.White;swap.AccessibleName="切换纯净或原站播放";
        swap.Click+=delegate{swap.Enabled=false;send(new {type="edge-swap"});};
        address.Controls.Add(site);address.Controls.Add(swap);address.Controls.Add(star);
        Controls.Add(view);Controls.Add(address);Controls.Add(strip);
        host.Controls.Add(this);host.Visible=true;host.BringToFront();
        clock.Tick+=delegate{Sample();};
        SetMode(false);NoVideo();
    }
    Button Add(string label,int w,Action fn){
        var b=new Button {Text=label,Width=w,Height=32,Font=new Font("Microsoft YaHei UI",12f,GraphicsUnit.Pixel),UseCompatibleTextRendering=true,FlatStyle=FlatStyle.Flat,Margin=new Padding(0,2,1,0),
          ForeColor=Color.FromArgb(71,58,106),BackColor=Color.White,Cursor=Cursors.Hand,TabStop=true};
        b.FlatAppearance.BorderSize=0;b.Click+=delegate{if(!disposed){send(new {type="touch"});fn();}};
        strip.Controls.Add(b);return b;
    }
    public async void Saved(bool error){
        if(disposed)return;
        snap.Text=error?"重试":"已存";
        await Task.Delay(1300);
        if(!disposed){snap.Text="抓拍";snap.Enabled=true;}
    }
    public void Theme(bool night){
        dark=night;
        BackColor=strip.BackColor=night?Color.FromArgb(27,33,58):Color.FromArgb(243,241,253);
        site.ForeColor=night?Color.White:Color.FromArgb(85,73,125);
        foreach(Button b in strip.Controls){
            b.BackColor=night?Color.FromArgb(45,52,84):Color.White;b.ForeColor=site.ForeColor;
        }
        SetMode(active);
        SetStar(saved,false);
    }
    public void SetMode(bool on){
        active=on;mode.Text=on?"安静播放":"主动陪看";
        mode.BackColor=on?Color.FromArgb(108,74,192):dark?Color.FromArgb(45,52,84):Color.White;
        mode.ForeColor=on||dark?Color.White:Color.FromArgb(92,60,164);
        mode.Enabled=hasMedia||on;
    }
    public void SetStar(bool on,bool error){
        if(disposed||Visual)return;
        if(!error)saved=on;
        star.Text=error?"重试收藏":saved?"★ 已收藏":"☆ 收藏";
        star.BackColor=dark?Color.FromArgb(45,52,84):saved?Color.FromArgb(255,237,205):Color.White;
        star.ForeColor=dark?Color.White:Color.FromArgb(85,73,125);
        star.Enabled=true;
    }
    async void PageChanged(bool loaded){
        if(disposed||Visual)return;
        int version=++pageVersion;
        star.Enabled=false;star.Text="☆ 收藏";star.BackColor=strip.BackColor;
        if(!loaded){send(new {type="edge-page"});return;}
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
        core.NavigationStarting+=(s,e)=>{
            if(e.Cancel)return;
            UserAgent(e.Uri);
            generation++;context=0;NoVideo();PageChanged(false);
            if(!e.Cancel)site.Text="  "+new Uri(e.Uri).Host+"  ·  加载中";
        };
        core.SourceChanged+=(s,e)=>{if(!e.IsNewDocument)PageChanged(true);};
        core.NavigationCompleted+=(s,e)=>{
            if(disposed)return;
            PageChanged(e.IsSuccess);
            if(e.IsSuccess)site.Text="  "+new Uri(core.Source).Host+(Visual?"  ·  公开预览":"  ·  手机浏览");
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
        if(!Visual)clock.Start();
    }
    void NoVideo(){
        if(hasMedia)send(new {type="edge-media"});
        hasMedia=false;mode.Enabled=active;play.Enabled=sound.Enabled=false;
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
            using(token.Register(()=>loaded.TrySetCanceled())){
                if(!await loaded.Task)throw new InvalidOperationException();
            }
            await Task.Delay(player?1250:550,token);
            if(player&&!Visual){
                await core.ExecuteScriptAsync("(()=>{const v=document.querySelector('video');if(v&&v.paused){v.muted=true;v.play().catch(()=>{})}})()");
            }
        }finally{if(!disposed){core.NavigationStarting-=start;core.NavigationCompleted-=handler;}}
    }
    // No page script gets a reference to the shell, a pipe, or the element map.
    async Task<Dictionary<string,object>> Evaluate(ActionData a){
        int start=generation;
        if(context==0){
            var tree=json.Deserialize<dynamic>(await core.CallDevToolsProtocolMethodAsync("Page.getFrameTree","{}"));
            string id=tree["frameTree"]["frame"]["id"];
            var isolated=json.Deserialize<dynamic>(await core.CallDevToolsProtocolMethodAsync("Page.createIsolatedWorld",
                json.Serialize(new {frameId=id,worldName="PocketRead"})));
            if(generation!=start||disposed)throw new InvalidOperationException();
            context=isolated["executionContextId"];
        }
        string expression=code+"\n("+json.Serialize(a)+")";
        var response=json.Deserialize<Dictionary<string,object>>(await core.CallDevToolsProtocolMethodAsync("Runtime.evaluate",
            json.Serialize(new {expression=expression,contextId=context,awaitPromise=true,returnByValue=true})));
        if(disposed||generation!=start||response.ContainsKey("exceptionDetails"))throw new InvalidOperationException();
        var result=(Dictionary<string,object>)response["result"];
        return result.ContainsKey("value")?result["value"] as Dictionary<string,object>:null;
    }
    async void Sound(){
        if(core==null||Visual)return;
        try{
            core.IsMuted=!core.IsMuted;
            if(!core.IsMuted)await core.ExecuteScriptAsync("document.querySelectorAll('video').forEach(v=>{v.volume=.25;v.muted=false})");
            sound.Text=core.IsMuted?"开声":"静音";
        }catch{}
    }
    async void Toggle(){
        if(core==null||Visual)return;
        try{
            await core.ExecuteScriptAsync("(()=>{const v=document.querySelector('video');if(v){if(v.paused)v.play().catch(()=>{});else v.pause()}})()");
            Sample();
        }catch{}
    }
    async void Sample(){
        if(core==null||reading||disposed||Visual||!Visible||!WebSurface.Public(core.Source))return;
        reading=true;
        try{
            var m=await Evaluate(new ActionData{kind="media"});
            if(m==null){NoVideo();return;}
            hasMedia=true;mode.Enabled=play.Enabled=sound.Enabled=true;
            play.Text=(bool)m["paused"]?"播放":"暂停";
            if(phone.WindowState==FormWindowState.Minimized)m["paused"]=true;
            m["wide"]=phone.Shape!="portrait";m["browser"]=core.BrowserProcessId;
            if(!(bool)m["paused"])send(new {type="touch"});
            if(player)site.Text="  一起看  ·  "+TimeSpan.FromSeconds(Convert.ToDouble(m["seconds"])).ToString(@"mm\:ss")+" / "+TimeSpan.FromSeconds(Convert.ToDouble(m["duration"])).ToString(@"mm\:ss")+"    "+(active?"正在陪看":"安静播放");
            send(new {type="edge-media",data=m});
        }catch{if(!disposed)NoVideo();}
        finally{reading=false;}
    }
    public void ShapeChanged(){
        wide.Text=phone.Shape=="portrait"?"横屏":phone.Shape=="landscape"?"影院":"竖屏";
    }
    public async void Control(string op){
        if(core==null||Visual||disposed)return;
        if(op=="sound"||op=="mute"){if(core.IsMuted==(op=="sound"))Sound();return;}
        if(op=="play"||op=="pause"){
            string js=op=="play"?"play().catch(()=>{})":"pause()";
            try{await core.ExecuteScriptAsync("document.querySelector('video')?."+js);}catch{}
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
            if(a.kind=="still"&&!Visual&&Visible&&!hasMedia&&WebSurface.Public(core.Source)){
                int v=generation;
                var image=await WebSurface.Capture(core,null);
                if(disposed||generation!=v)throw new InvalidOperationException();
                return new {jpeg=image,seconds=0};
            }
            if(a.kind=="frame"){
                if(!hasMedia||!Visible||(phone.WindowState==FormWindowState.Minimized))throw new InvalidOperationException();
                return await WebSurface.Frame(core,msg.ticket,a.on);
            }
            if(a.kind=="go"||Visual){
                swap.Enabled=true;swap.Visible=a.canSwap&&!Visual;
                swap.Text=a.original?"纯净":"原站";
                await Navigate(a.url,token);
            }
            if(a.kind=="go"&&(player||a.canSwap)&&!Visual){Sample();return new {wide=phone.Shape!="portrait"};}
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
        }finally{busy=false;current=null;}
    }
    public void Shutdown(){
        if(disposed)return;
        disposed=true;
        life.Cancel();clock.Stop();clock.Dispose();
        if(core==null)drained.TrySetResult(true);
        view.Dispose();
        Dispose();
    }
}
