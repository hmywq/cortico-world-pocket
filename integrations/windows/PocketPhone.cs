using System;
using System.IO;
using System.Drawing;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

sealed partial class PocketPhone : Form {
    WebView2 view=new WebView2();
    readonly Panel web=new Panel {Dock=DockStyle.Fill,Visible=false};
    EdgeBrowser browser;
    Task webDrained=Task.FromResult(true);
    void LeaveBrowser(bool tell){
        var old=browser;
        if(old==null)return;
        browser=null;web.Visible=false;
        old.Shutdown();
        webDrained=Task.WhenAll(webDrained,Task.WhenAny(old.Closed,Task.Delay(3600)));
        if(tell)Report(new {type="edge-close"});
    }
    async void BrowserCommand(EdgeBrowser.Message m){
        if(m.type=="edge-cinema"){if(browser!=null)browser.ApplyCinema(m.action);return;}
        if(m.type=="edge-control"){if(browser!=null)browser.Control(m.ticket);return;}
        if(m.type=="edge-stop"){LeaveBrowser(false);return;}
        if(m.type=="edge-cancel"){if(browser!=null)browser.Cancel(m.ticket);return;}
        if(m.type=="edge-invite"){if(browser!=null)browser.Invite();return;}
        if(m.type=="edge-mode"){if(browser!=null)browser.SetMode(m.mode??(m.enabled?"together":"quiet"));return;}
        if(m.type=="edge-saved"){if(browser!=null)browser.Saved(m.error);return;}
        if(m.type=="edge-star"){if(browser!=null)browser.SetStar(m.saved,m.error);return;}
        if(m.type!="edge"||m.action==null)return;
        bool visual=m.action.kind=="visual";
        object data;
        EdgeBrowser target=null;
        try{
            RefreshFocus(false);
            if(browser!=null&&browser.Visual!=visual)LeaveBrowser(false);
            if(browser==null){
                if(m.action.kind!="go"&&!visual)throw new InvalidOperationException();
                await webDrained;
                if(closing||browser!=null)throw new InvalidOperationException();
                browser=new EdgeBrowser(this,web,storage,visual,Report,()=>LeaveBrowser(true),ChangeShape);
            }
            target=browser;
            data=await target.Run(m);
            if(target!=browser)throw new OperationCanceledException();
        }catch(Exception err){
            Report(new {type="edge-error",stage=m.action.kind,reason=err.GetType().Name,number=err.HResult});
            data=new {error="页面未就绪或访问受限，请在手机内核对后重新查看"};
        }finally{if(visual&&target==browser)LeaveBrowser(false);}
        Report(new {type="edge-result",ticket=m.ticket,data=data});
    }
    readonly Panel bar=new Panel();
    readonly Label grip=new Label();
    readonly Button sizeButton=new Button();
    readonly JavaScriptSerializer json=new JavaScriptSerializer();
    TaskCompletionSource<bool> drained=new TaskCompletionSource<bool>();
    readonly string storage,position;
    CoreWebView2 core;
    CoreWebView2Environment environment;
    bool folded,closing,released,ready,moving;
    int scale=1;
    Point anchor,offset;
    readonly string[] names={"紧凑","标准","放大"};
    readonly int[] widths={344,400,448};
    readonly int[] heights={602,700,784};
    protected override bool ShowWithoutActivation {get{return true;}}
    protected override CreateParams CreateParams {
        get{var p=base.CreateParams;p.ExStyle|=0x08000000;return p;}
    }
    [System.Runtime.InteropServices.DllImport("user32.dll")]
    static extern bool SetProcessDPIAware();
    [STAThread] static void Main(string[] args){
        double x;
        if((args.Length!=3&&args.Length!=5)||!System.Text.RegularExpressions.Regex.IsMatch(args[2],@"\A[1-9]\d{0,4}\z")||!Path.IsPathRooted(args[0])||!double.TryParse(args[1],System.Globalization.NumberStyles.Float,System.Globalization.CultureInfo.InvariantCulture,out x)||!(x>=0&&x<=1))return;
        try{if(!SetProcessDpiAwarenessContext(new IntPtr(-4)))SetProcessDPIAware();}catch(EntryPointNotFoundException){SetProcessDPIAware();}
        Console.SetOut(new StreamWriter(Console.OpenStandardOutput(),new UTF8Encoding(false)){AutoFlush=true});
        Console.SetIn(new StreamReader(Console.OpenStandardInput(),Encoding.UTF8));
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new PocketPhone(args[0],x,args[2],args.Length<5||args[3]!="off",args.Length==5&&args[4]=="manual"));
    }
    void AddButton(Button b,string text,int width,Action action){
        b.Dock=DockStyle.Right;b.Text=text;b.Width=width;b.Cursor=Cursors.Hand;b.AccessibleName=text;b.TabStop=true;
        b.FlatStyle=FlatStyle.Flat;b.FlatAppearance.BorderSize=0;
        b.ForeColor=Color.White;b.BackColor=bar.BackColor;
        b.FlatAppearance.MouseOverBackColor=Color.FromArgb(95,79,155);
        b.Click+=delegate{Report(new {type="user-touch"});action();};
        bar.Controls.Add(b);
    }
    PocketPhone(string path,double pet,string port,bool enabled,bool manual){
        page="http://127.0.0.1:"+port+"/";
        storage=path;position=Path.Combine(path,"window.json");
        Text="口袋手机";StartPosition=FormStartPosition.Manual;
        FormBorderStyle=FormBorderStyle.None;ShowInTaskbar=false;Opacity=0;
        tab=new DockHandle(()=>RefreshFocus(true),Report);
        BackColor=Color.FromArgb(245,244,253);Font=new Font("Microsoft YaHei UI",9);
        var area=Screen.PrimaryScreen.WorkingArea;
        int x=area.Left+(int)(area.Width*pet);
        anchor=new Point(pet<.5?x+125:x-520,area.Bottom-heights[scale]-18);
        try{
            if(File.Exists(position)){
                var saved=json.Deserialize<int[]>(File.ReadAllText(position));
                if(saved.Length>=3&&saved[2]>=0&&saved[2]<=2){
                    anchor=new Point(saved[0],saved[1]);scale=saved[2];
                    if(saved.Length>=4)Shape=shapes[Clamp(saved[3],0,2)];
                }
            }
        }catch{}
        bar.Dock=DockStyle.Top;bar.Height=40;bar.BackColor=Color.FromArgb(39,35,63);
        grip.AutoEllipsis=true;grip.UseMnemonic=false;grip.Text="  ✦  口袋手机";grip.ForeColor=Color.White;grip.Dock=DockStyle.Fill;
        grip.TextAlign=ContentAlignment.MiddleLeft;grip.Cursor=Cursors.SizeAll;
        grip.MouseDown+=(s,e)=>{if(e.Button==MouseButtons.Left){CancelGlide();Opacity=1;CommitSize();DrawBox(full);offset=e.Location;grip.Capture=moving=true;}};
        grip.MouseMove+=(s,e)=>{if(moving)Location=new Point(Left+e.X-offset.X,Top+e.Y-offset.Y);};
        grip.MouseUp+=(s,e)=>{if(moving){grip.Capture=moving=false;anchor=Location;Arrange(true);}};
        bar.Controls.Add(grip);
        AddButton(shapeButton,"横屏",52,()=>ChangeShape("rotate"));
        AddButton(sizeButton,"标准",60,()=>{scale=(scale+1)%3;Arrange(true);});
        AddButton(new Button(),"贴边",47,()=>Fold(true));
        AddButton(new Button(),"收起",53,Close);
        view.Dock=DockStyle.Fill;view.DefaultBackgroundColor=BackColor;
        Controls.Add(web);Controls.Add(view);Controls.Add(bar);
        Arrange(false);
        Shown+=delegate{StartPhone(enabled,manual);};
        FormClosing+=Finish;
    }
    static int Clamp(int n,int lo,int hi){return Math.Max(lo,Math.Min(hi,n));}
    void Arrange(bool save){LayoutTarget(save);}
    void SavePosition(){
        try{File.WriteAllText(position,json.Serialize(new[]{anchor.X,anchor.Y,scale,Array.IndexOf(shapes,Shape)}));}catch{}
    }
    void Report(object data){
        if(closing)return;
        try{Console.WriteLine(json.Serialize(data));Console.Out.Flush();}catch(IOException){Close();}
    }
    async void ReadPipe(){
        try{
            while(!closing){
                var data=await Task.Run(()=>Console.ReadLine());
                if(closing)return;
                if(data==null||data=="close"){Close();return;}
                if(data=="night"||data=="day")continue;
                if(FocusCommand(data))continue;
                if(data=="rotate"||Array.IndexOf(shapes,data)>=0){ChangeShape(data);continue;}
                if(data=="scale"){scale=(scale+1)%3;Arrange(true);continue;}
                if(data.StartsWith("{\"type\":\"edge")){
                    BrowserCommand(json.Deserialize<EdgeBrowser.Message>(data));
                    continue;
                }
                if(ready&&data.Length<8500000)core.PostWebMessageAsJson(data);
            }
        }catch{if(!closing)Close();}
    }
    async void LoadPhone(){
        try{
            var env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(storage,"runtime"));
            if(closing)return;
            await view.EnsureCoreWebView2Async(env);
            if(closing)return;
            var exited=new TaskCompletionSource<bool>();
            drained=exited;environment=env;env.BrowserProcessExited+=(s,e)=>exited.TrySetResult(true);
            core=view.CoreWebView2;
            RefreshFocus(false);core.IsMuted=Quiet;
            core.Settings.AreDevToolsEnabled=false;core.Settings.AreDefaultContextMenusEnabled=false;
            core.Settings.AreHostObjectsAllowed=false;core.Settings.IsPasswordAutosaveEnabled=false;
            core.Settings.IsGeneralAutofillEnabled=false;core.Settings.IsStatusBarEnabled=false;
            core.DocumentTitleChanged+=(s,e)=>{
                if(core==null||s!=core)return;
                string name=core.DocumentTitle;
                if(closing||String.IsNullOrWhiteSpace(name)||name.Length>32||name.Contains("://"))return;
                Text=name;grip.Text="  ✦  "+name;
            };
            core.NewWindowRequested+=(s,e)=>e.Handled=true;
            core.PermissionRequested+=(s,e)=>e.State=CoreWebView2PermissionState.Deny;
            view.AllowExternalDrop=true;
            var html=File.ReadAllBytes(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"phone.html"));
            core.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All);
            core.WebResourceRequested+=(s,e)=>{
                if(e.Request.Uri.StartsWith(page+"media/",StringComparison.Ordinal) &&
                    (e.Request.Method=="GET"||e.Request.Method=="HEAD"||e.Request.Method=="POST"))return;
                if(e.Request.Uri.StartsWith("blob:",StringComparison.Ordinal))return;
                e.Response=e.Request.Uri==page
                    ?env.CreateWebResourceResponse(new MemoryStream(html),200,"OK","Content-Type: text/html; charset=utf-8\r\nCache-Control: no-store")
                    :env.CreateWebResourceResponse(null,403,"Blocked","");};
            core.NavigationStarting+=(s,e)=>{if(e.Uri!=page)e.Cancel=true;};
            core.NavigationCompleted+=(s,e)=>{if(!e.IsSuccess)Report(new {type="navigation",reason=e.WebErrorStatus.ToString()});};
            core.DownloadStarting+=(s,e)=>e.Cancel=true;
            core.WebMessageReceived+=(s,e)=>{
                if(closing||core==null||s!=core||e.Source!=page)return;
                var data=e.WebMessageAsJson;
                if(data.Length>8500000)return;
                if(data=="{\"type\":\"pick-movies\"}"){ChooseMovies();return;}
                if(data=="{\"type\":\"painted\"}"){Painted();return;}
                if(data=="{\"type\":\"user-touch\"}"){RefreshFocus(true);return;}
                ready=true;
                Console.WriteLine(data);Console.Out.Flush();
            };
            Arrange(false);
            core.Navigate(page);
        }catch{Report(new {type="error"});Close();}
    }
    async void Finish(object sender,FormClosingEventArgs e){
        if(released)return;
        e.Cancel=true;if(closing)return;
        Report(new {type="dismiss"});
        closing=true;observe.Dispose();CancelGlide();frames.Dispose();tab.Dispose();LeaveBrowser(false);
        if(Visible&&DockHandle.Animate){
            if(ready&&core!=null)try{core.PostWebMessageAsJson("{\"type\":\"put\"}");}catch(InvalidOperationException){}
            await Task.Delay(65);
            double start=Opacity;
            var exit=new WindowMotion();exit.Start(start,0,126);
            var clock=System.Diagnostics.Stopwatch.StartNew();
            while(clock.ElapsedMilliseconds<126){Opacity=exit.At(clock.ElapsedMilliseconds);await Task.Delay(15);}
        }
        Hide();view.Dispose();
        if(environment!=null)await Task.WhenAny(drained.Task,Task.Delay(3600));
        await webDrained;
        released=true;BeginInvoke(new Action(Close));
    }
}
