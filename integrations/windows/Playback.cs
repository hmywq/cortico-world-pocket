using System;
using System.Collections.Generic;
using System.Drawing;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

sealed partial class EdgeBrowser {
    readonly FlowLayoutPanel rescue=new FlowLayoutPanel {Dock=DockStyle.Top,Height=44,Visible=false,WrapContents=false,
        Padding=new Padding(3),BackColor=Color.FromArgb(40,35,70)};
    readonly Label lamp=new Label {Dock=DockStyle.Left,Width=96,TextAlign=ContentAlignment.MiddleCenter,Visible=false};
    readonly ContextMenuStrip choices=new ContextMenuStrip();
    string watchMode="quiet",bvid;
    int part=1;
    bool documentReady,firstFrame,started;
    DateTime loading;
    string Status {get{return watchMode=="solo"?"她在看":watchMode=="together"?"一起看":"安静挂播";}}
    bool Movie {get{return !String.IsNullOrEmpty(bvid)&&!douyin&&!Visual;}}
    void Playback(){
        address.Controls.Add(lamp);
        foreach(string item in new[]{"solo","together","quiet"}){
            string id=item;
            choices.Items.Add(item=="solo"?"她在看 · 偶尔看一眼":item=="together"?"一起看 · 跟画面聊": "安静挂播 · 不看画面",
              null,(o,e)=>send(new {type="cowatch",mode=id}));
        }
        lamp.Click+=delegate{Choose();};
        lamp.Cursor=Cursors.Hand;
        Controls.Add(rescue);rescue.BringToFront();
        foreach(string name in new[]{"重刷","移动页","原站","纯净"}){
            string kind=name;
            var b=new Button {Text=kind,Width=70,Height=32,ForeColor=ink,FlatStyle=FlatStyle.Flat};
            Frost(b);rescue.Controls.Add(b);
            b.Click+=delegate{
                if(disposed||!Movie)return;
                send(new {type="user-touch"});
                if(kind=="重刷"){core.Reload();return;}
                string target=kind=="纯净"?"https://player.bilibili.com/player.html?bvid="+bvid+"&autoplay=1&muted=1&danmaku=0&p="+part:
                    "https://"+(kind=="原站"?"www":"m")+".bilibili.com/video/"+bvid+"?p="+part;
                core.Navigate(target);
            };
        }
        Disposed+=delegate{choices.Dispose();};
    }
    public async void Invite(){
        if(disposed||watchMode!="solo"||!hasMedia)return;
        mode.Text="一起看？ ▾";mode.BackColor=Color.FromArgb(103,75,175);
        await Task.Delay(12000);
        if(!disposed)SetMode(watchMode);
    }
    void Choose(){if(!disposed&&hasMedia)choices.Show(mode,new Point(0,0),ToolStripDropDownDirection.AboveRight);}
    public void SetMode(string next){
        watchMode=next;active=next!="quiet";
        mode.Text=Status+" ▾";lamp.Text="● "+Status;
        lamp.ForeColor=next=="quiet"?Color.LightGray:next=="solo"?Color.Aquamarine:Color.Gold;
        Frost(mode);if(active)mode.BackColor=violet;
        mode.Enabled=hasMedia;
        VideoButtons();
    }
    void BeginMovie(string url){
        documentReady=false;firstFrame=false;started=false;rescue.Visible=false;
        loading=DateTime.UtcNow;bvid=null;part=1;
        if(Visual||douyin)return;
        var u=new Uri(url);
        if(!Regex.IsMatch(u.Host,@"^(player|m|www)\.bilibili\.com$"))return;
        var m=Regex.Match(u.PathAndQuery,@"(?:/video/|[?&]bvid=)(BV[a-zA-Z0-9]{10})(?:[/?&]|$)");
        if(!m.Success)return;
        bvid=m.Groups[1].Value;
        var p=Regex.Match(u.Query,@"[?&]p=(\d{1,5})");
        if(p.Success)part=Math.Max(1,Int32.Parse(p.Groups[1].Value));
        Deadline(generation);
    }
    async void Deadline(int version){
        await Task.Delay(8000);
        if(disposed||generation!=version||firstFrame||!Movie)return;
        Rescue("未出画，可重刷或换页面");
    }
    void Rescue(string text){
        if(!Movie||disposed)return;
        site.Text=text;
        rescue.Visible=true;rescue.BringToFront();
        rescue.Top=address.Bottom;
    }
    void MediaReady(Dictionary<string,object> m){
        if(firstFrame||!Movie||Convert.ToInt32(m["frames"])<1||Convert.ToDouble(m["seconds"])<=0||(bool)m["paused"])return;
        firstFrame=true;rescue.Visible=false;
        clock.Interval=Special&&screen=="reels"?240:650;
        send(new {type="edge-ready",elapsed=(int)(DateTime.UtcNow-loading).TotalMilliseconds});
    }
    void Ready(CoreWebView2DOMContentLoadedEventArgs e){
        if(disposed||e.NavigationId!=navigating||!Movie||CleanPage(core.Source))return;
        documentReady=true;clock.Interval=200;clock.Start();
        Sample();
    }
    async Task StartPlayback(int version){
        if(started||!player||disposed||generation!=version||!CanRead()||Visual)return;
        var value=await Evaluate(new ActionData {kind="transport",op="start",rate=rate});
        if(value!=null&&version==generation)started=true;
    }
}
