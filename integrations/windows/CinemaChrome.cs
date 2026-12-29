using System;
using System.Collections.Generic;
using System.Drawing;
using System.Threading.Tasks;
using System.Windows.Forms;

// This chrome is owned by the phone, outside every third-party document.
sealed partial class EdgeBrowser {
    const string cleanHint="抖音 · 零脚本  ｜  如需验证，可换口袋刷刷";
    readonly FlowLayoutPanel rail=new FlowLayoutPanel {AutoSize=true,AutoSizeMode=AutoSizeMode.GrowAndShrink,WrapContents=false,
        FlowDirection=FlowDirection.TopDown,BackColor=Color.FromArgb(34,31,63),Padding=new Padding(4)};
    readonly Button fallback=new Button();
    Button faster,invite,exitDuo,merge;
    string guestId,nick,partner;
    readonly Panel members=new Panel {Dock=DockStyle.Left,Visible=false};
    string screen,screenKey,badge;
    double rate=1;
    DateTime bubbleUntil;
    bool confirmInvite;
    bool Duo {get{return player&&screen=="duo";}}
    bool Special {get{return Duo||player&&screen=="reels";}}
    static bool CleanPage(string url){
        Uri uri;
        if(!Uri.TryCreate(url,UriKind.Absolute,out uri))return true;
        var host=uri.IdnHost.TrimEnd('.');
        return host.Equals("douyin.com",StringComparison.OrdinalIgnoreCase)||host.EndsWith(".douyin.com",StringComparison.OrdinalIgnoreCase);
    }
    bool CanRead(){
        return !disposed&&core!=null&&navigating==0&&!douyin&&WebSurface.Public(core.Source)&&!CleanPage(core.Source);
    }
    void CinemaAction(string op){
        if(disposed)return;
        send(new {type="user-touch"});
        send(new {type="cinema-action",op=op,key=screenKey});
    }
    Button Tool(string text,string name,Action action){
        var b=new Button {Text=text,AccessibleName=name,ForeColor=ink,FlatStyle=FlatStyle.Flat,Margin=new Padding(1)};
        b.FlatAppearance.BorderSize=0;Frost(b);
        b.Click+=delegate{if(!disposed&&Special)action();};
        rail.Controls.Add(b);return b;
    }
    void SetupCinema(){
        members.Paint+=DrawMembers;
        address.Controls.Add(members);
        fallback.Text="换口袋刷刷";fallback.AccessibleName="切换到竖屏口袋刷刷";
        fallback.FlatStyle=FlatStyle.Flat;fallback.FlatAppearance.BorderSize=0;
        fallback.ForeColor=ink;fallback.Visible=false;fallback.Margin=new Padding(0,2,1,0);Frost(fallback);
        fallback.Click+=delegate{if(douyin)CinemaAction("fallback");};
        strip.Controls.Add(fallback);
        Tool("↑","上一条",()=>CinemaAction("prev"));
        Tool("↓","下一条",()=>CinemaAction("next"));
        faster=Tool("1×","切换倍速",async()=>{
            rate=rate==1?1.25:rate==1.25?1.5:rate==1.5?2:1;
            await Transport("speed",0);faster.Text=rate+"×";
        });
        invite=Tool("邀请","叫主人一起看",()=>CinemaAction(confirmInvite?"confirm-invite":"invite"));
        merge=Tool("合屏","收起副屏",()=>phone.CollapseSeat());
        exitDuo=Tool("单看","退出合屏",()=>CinemaAction("solo"));
        rail.Visible=false;Controls.Add(rail);rail.BringToFront();
        SizeChanged+=delegate{PlaceRail();};
        view.Parent.ClientSizeChanged+=delegate{FitReel();};
        rail.SizeChanged+=delegate{PlaceRail();};
        view.Parent.ClientSizeChanged+=delegate{FitReel();};
    }
    void DrawMembers(object sender,PaintEventArgs e){
        var g=e.Graphics;
        g.SmoothingMode=System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
        int h=members.Height,d=(int)(h*.72),y=(h-d)/2;
        if(d<5)return;
        using(var brush=new SolidBrush(Color.FromArgb(39,33,73)))g.FillRectangle(brush,members.ClientRectangle);
        var seats=new[]{nick,partner};
        for(int i=0;i<2;i++){
            int x=10+i*(d-4);
            using(var bg=new SolidBrush(i==0?Color.FromArgb(172,191,255):Color.FromArgb(255,205,185)))
                g.FillEllipse(bg,x,y,d,d);
            TextRenderer.DrawText(g,String.IsNullOrEmpty(seats[i])?"星":seats[i].Substring(0,1),
                Font,new Rectangle(x,y,d,d),Color.FromArgb(40,32,72),TextFormatFlags.HorizontalCenter|TextFormatFlags.VerticalCenter|TextFormatFlags.NoPrefix);
        }
        using(var dot=new SolidBrush(Color.FromArgb(98,236,188)))g.FillEllipse(dot,12+d*2,h/2-4,9,9);
    }
    void FitReel(){
        if(disposed||!player||screen!="reels"||Height<100)return;
        int h=Math.Max(1,Height-address.Height-strip.Height),w=Math.Min(Width,h*9/16);
        view.Bounds=new Rectangle((Width-w)/2,address.Height,w,h);
    }
    void PlaceRail(){
        if(!rail.Visible)return;
        rail.Location=new Point(Math.Max(0,Width-rail.Width-12),Math.Max(address.Height+8,(Height-rail.Height)/2));
    }
    void UpdateChrome(){
        bool normal=!Visual&&!douyin&&!Special;
        clock.Interval=Special&&screen=="reels"?240:650;
        view.Dock=Special&&screen=="reels"?DockStyle.None:DockStyle.Fill;
        FitReel();
        bool paired=Duo&&!String.IsNullOrEmpty(partner);
        phone.Seat(paired?guestId:null,nick);
        merge.Visible=paired&&!String.IsNullOrEmpty(guestId);
        members.Visible=paired;members.Width=(int)(84*phone.PhoneDpi/96.0);members.Invalidate();
        star.Visible=normal;snap.Visible=!douyin;fallback.Visible=douyin&&!Visual;
        if(!normal)swap.Visible=false;
        rail.Visible=Special&&!Visual;
        faster.Visible=!Duo;
        invite.Visible=exitDuo.Visible=Duo;
        double scale=phone.PhoneDpi/96.0;
        foreach(Button b in rail.Controls)b.Size=new Size((int)(47*scale),(int)(38*scale));
        confirmInvite=false;invite.Text="邀请";invite.AccessibleName="叫主人一起看";bubbleUntil=DateTime.MinValue;
        if(Special||douyin){
            core.IsMuted=true;sound.Text="开声";
            rate=1;faster.Text="1×";
        }
        if(Special){rail.BringToFront();PlaceRail();}
        VideoButtons();
    }
    async Task Transport(string op,double time){
        if(!CanRead()||Visual)return;
        try{await Evaluate(new ActionData{kind="transport",op=op,seconds=time,rate=rate});}catch{}
    }
    public async void ApplyCinema(ActionData a){
        if(disposed||!Special||a==null||a.key!=screenKey)return;
        if(a.op=="invitation"){
            confirmInvite=a.on;invite.Text=a.on?"确认":"邀请";invite.AccessibleName=a.on?"确认提交邀请":"叫主人一起看";
            site.Text=a.badge;bubbleUntil=DateTime.UtcNow.AddSeconds(a.on?30:6);return;
        }
        if(a.badge!=null)badge=a.badge;
        if(a.op=="solo"){
            screen=null;UpdateChrome();site.Text="已回到单人放映";return;
        }
        if(a.op=="pause"||a.op=="resume"||a.op=="align"||a.op=="hold")await Transport(a.op,a.seconds);
    }
    void MediaStatus(Dictionary<string,object> data){
        if(DateTime.UtcNow<bubbleUntil)return;
        if(confirmInvite){confirmInvite=false;invite.Text="邀请";invite.AccessibleName="叫主人一起看";}
        site.Text=badge+"   ·   "+TimeSpan.FromSeconds(Convert.ToDouble(data["seconds"])).ToString(@"mm\:ss")+
            " / "+TimeSpan.FromSeconds(Convert.ToDouble(data["duration"])).ToString(@"mm\:ss");
        object step;
        if(data.TryGetValue("step",out step)){
            data.Remove("step");
            if(!Duo&&Math.Abs(Convert.ToInt32(step))==1)CinemaAction(Convert.ToInt32(step)>0?"next":"prev");
        }
    }
}
