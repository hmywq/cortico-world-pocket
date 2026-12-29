using System;
using System.IO;
using System.Drawing;
using System.Drawing.Drawing2D;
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
    bool dark;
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
        if(m.type=="edge-control"){if(browser!=null)browser.Control(m.ticket);return;}
        if(m.type=="edge-stop"){LeaveBrowser(false);return;}
        if(m.type=="edge-cancel"){if(browser!=null)browser.Cancel(m.ticket);return;}
        if(m.type=="edge-mode"){if(browser!=null)browser.SetMode(m.enabled);return;}
        if(m.type=="edge-saved"){if(browser!=null)browser.Saved(m.error);return;}
        if(m.type=="edge-star"){if(browser!=null)browser.SetStar(m.saved,m.error);return;}
        if(m.type!="edge"||m.action==null)return;
        bool visual=m.action.kind=="visual";
        object data;
        EdgeBrowser target=null;
        try{
            if(folded)Fold(false);
            if(browser!=null&&browser.Visual!=visual)LeaveBrowser(false);
            if(browser==null){
                if(m.action.kind!="go"&&!visual)throw new InvalidOperationException();
                await webDrained;
                if(closing||folded||browser!=null)throw new InvalidOperationException();
                browser=new EdgeBrowser(this,web,storage,visual,Report,()=>LeaveBrowser(true),ChangeShape);
                browser.ShapeChanged();
                browser.Theme(dark);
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
    readonly Button restore=new Button(),sizeButton=new Button();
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
    [System.Runtime.InteropServices.DllImport("user32.dll")]
    static extern bool SetProcessDPIAware();
    [STAThread] static void Main(string[] args){
        double x;
        if(args.Length!=3||!System.Text.RegularExpressions.Regex.IsMatch(args[2],@"\A[1-9]\d{0,4}\z")||!Path.IsPathRooted(args[0])||!double.TryParse(args[1],System.Globalization.NumberStyles.Float,System.Globalization.CultureInfo.InvariantCulture,out x)||!(x>=0&&x<=1))return;
        try{if(!SetProcessDpiAwarenessContext(new IntPtr(-4)))SetProcessDPIAware();}catch(EntryPointNotFoundException){SetProcessDPIAware();}
        Console.SetOut(new StreamWriter(Console.OpenStandardOutput(),new UTF8Encoding(false)){AutoFlush=true});
        Console.SetIn(new StreamReader(Console.OpenStandardInput(),Encoding.UTF8));
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new PocketPhone(args[0],x,args[2]));
    }
    void AddButton(Button b,string text,int width,Action action){
        b.Dock=DockStyle.Right;b.Text=text;b.Width=width;b.Cursor=Cursors.Hand;b.AccessibleName=text;b.TabStop=true;
        b.FlatStyle=FlatStyle.Flat;b.FlatAppearance.BorderSize=0;
        b.ForeColor=Color.White;b.BackColor=bar.BackColor;
        b.FlatAppearance.MouseOverBackColor=Color.FromArgb(95,79,155);
        b.Click+=delegate{action();};
        bar.Controls.Add(b);
    }
    PocketPhone(string path,double pet,string port){
        page="http://127.0.0.1:"+port+"/";
        storage=path;position=Path.Combine(path,"window.json");
        Text="口袋手机";StartPosition=FormStartPosition.Manual;
        FormBorderStyle=FormBorderStyle.None;TopMost=true;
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
        grip.MouseDown+=(s,e)=>{if(e.Button==MouseButtons.Left){offset=e.Location;grip.Capture=moving=true;}};
        grip.MouseMove+=(s,e)=>{if(moving)Location=new Point(Left+e.X-offset.X,Top+e.Y-offset.Y);};
        grip.MouseUp+=(s,e)=>{if(moving){grip.Capture=moving=false;anchor=Location;Arrange(true);}};
        bar.Controls.Add(grip);
        AddButton(shapeButton,"横屏",52,()=>ChangeShape("rotate"));
        AddButton(sizeButton,"标准",60,()=>{scale=(scale+1)%3;Arrange(true);});
        AddButton(new Button(),"贴边",47,()=>Fold(true));
        AddButton(new Button(),"收起",53,Close);
        restore.Text="✦";restore.Font=new Font("Segoe UI Symbol",19);
        restore.ForeColor=Color.White;restore.BackColor=bar.BackColor;restore.Dock=DockStyle.Fill;
        restore.AccessibleName="展开手机";restore.FlatStyle=FlatStyle.Flat;restore.FlatAppearance.BorderSize=0;
        restore.Visible=false;restore.Click+=delegate{Fold(false);};
        view.Dock=DockStyle.Fill;view.DefaultBackgroundColor=BackColor;
        Controls.Add(web);Controls.Add(view);Controls.Add(bar);Controls.Add(restore);
        Arrange(false);
        Shown+=delegate{ReadPipe();LoadPhone();};
        FormClosing+=Finish;
    }
    static int Clamp(int n,int lo,int hi){return Math.Max(lo,Math.Min(hi,n));}
    void Arrange(bool save){
        var a=Screen.FromPoint(anchor).WorkingArea;
        var fitted=Fit(a);
        int w=fitted.Width,h=fitted.Height;
        anchor=new Point(Clamp(anchor.X,a.Left,a.Right-w),Clamp(anchor.Y,a.Top,a.Bottom-h));
        var big=new Rectangle(anchor,new Size(w,h));
        Bounds=folded?new Rectangle(big.Left+w/2<a.Left+a.Width/2?a.Left:a.Right-48,Clamp(big.Top+72,a.Top,a.Bottom-54),48,54):big;
        sizeButton.Text=names[scale];sizeButton.Visible=!folded&&Shape=="portrait";
        shapeButton.Text=Shape=="portrait"?"横屏":Shape=="landscape"?"影院":"竖屏";
        if(browser!=null)browser.ShapeChanged();
        var old=Region;
        using(var curve=new GraphicsPath()){
            int d=folded?38:Math.Min(Width,Height)/7;
            curve.AddArc(0,0,d,d,180,90);curve.AddArc(Width-d,0,d,d,270,90);
            curve.AddArc(Width-d,Height-d,d,d,0,90);curve.AddArc(0,Height-d,d,d,90,90);curve.CloseFigure();
            Region=new Region(curve);
        }
        if(old!=null)old.Dispose();
        if(save)try{File.WriteAllText(position,json.Serialize(new[]{anchor.X,anchor.Y,scale,Array.IndexOf(shapes,Shape)}));}catch{}
        if(core!=null)view.ZoomFactor=Zoom(w);
        Report(new {type="bounds",shape=Shape,x=Left,y=Top,w=Width,h=Height,scale=scale,folded=folded,browser=core==null?0:core.BrowserProcessId});
    }
    async void Fold(bool next){
        if(next==folded||closing)return;
        if(next)LeaveBrowser(true);
        folded=next;
        restore.Visible=next;bar.Visible=!next;
        if(next){
            view.Visible=false;
            if(core!=null&&ready){
                bool editing=true;
                try{
                    editing=await core.ExecuteScriptAsync("Boolean(document.querySelector('main>div')?.shadowRoot?.querySelector('#edit,#memoryDraft,.curtain,.stickerHead.selecting,#rename input:focus,.cinema input:focus,.customize input:focus,.store input:focus'))")!="false";
                }catch{}
                if(closing||!folded)return;
                if(!editing){
                    ready=false;core=null;view.Dispose();
                }else try{await core.TrySuspendAsync();}catch{}
            }
        }else if(view.IsDisposed){
            await Task.WhenAny(drained.Task,Task.Delay(3600));
            if(closing||folded)return;
            view=new WebView2 {Dock=DockStyle.Fill,DefaultBackgroundColor=BackColor};
            Controls.Add(view);view.BringToFront();
            LoadPhone();
        }else{
            if(core!=null&&core.IsSuspended)core.Resume();
            view.Visible=true;
        }
        Arrange(false);
        Report(new {type="touch"});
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
                if(data=="night"||data=="day"){
                    dark=data=="night";
                    if(browser!=null)browser.Theme(dark);
                    continue;
                }
                if(data=="unfold"){if(folded)Fold(false);continue;}
                if(data=="fold"){Fold(true);continue;}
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
        closing=true;LeaveBrowser(false);
        if(!SystemInformation.HighContrast&&SystemInformation.IsMenuAnimationEnabled){
            if(ready&&core!=null)try{core.PostWebMessageAsJson("{\"type\":\"put\"}");}catch(InvalidOperationException){}
            await Task.Delay(65);
            for(int step=4;step>=1;step--){Opacity=step*.2;await Task.Delay(27);}
        }
        Hide();view.Dispose();
        if(environment!=null)await Task.WhenAny(drained.Task,Task.Delay(3600));
        await webDrained;
        released=true;BeginInvoke(new Action(Close));
    }
}
