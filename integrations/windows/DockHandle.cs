using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;

// Independent of the WebView. The parked phone keeps its actual viewport and media session.
sealed class DockHandle : Form {
    readonly Timer timer=new Timer {Interval=15};
    readonly Stopwatch time=new Stopwatch();
    readonly WindowMotion movement=new WindowMotion();
    readonly Action take;
    readonly Action<object> report;
    readonly System.Collections.Generic.List<int[]> path=new System.Collections.Generic.List<int[]>();
    int last,gap,travel;
    Rectangle dock,peek;
    double amount;
    bool hover;
    [System.Runtime.InteropServices.DllImport("user32.dll")]
    static extern bool SystemParametersInfo(uint action,uint param,out int enabled,uint flags);
    public static bool Animate {
        get{
            int enabled;
            // SPI_GETMENUANIMATION is a separate preference for system menus.
            return !SystemInformation.HighContrast&&
                (!SystemParametersInfo(0x1042,0,out enabled,0)||enabled!=0);
        }
    }
    protected override bool ShowWithoutActivation {get{return true;}}
    protected override CreateParams CreateParams {
        get{var p=base.CreateParams;p.ExStyle|=0x08000000|0x80;return p;}
    }
    public DockHandle(Action takeOver,Action<object> log){
        take=takeOver;report=log;
        FormBorderStyle=FormBorderStyle.None;StartPosition=FormStartPosition.Manual;
        ShowInTaskbar=false;TopMost=true;DoubleBuffered=true;
        BackColor=Color.FromArgb(35,39,74);Cursor=Cursors.Hand;
        AccessibleName=Text="展开手机";AccessibleRole=AccessibleRole.PushButton;
        MouseEnter+=delegate{HoverTo(true);};
        MouseLeave+=delegate{HoverTo(false);};
        Click+=delegate{take();};
        timer.Tick+=delegate{Frame();};
    }
    protected override AccessibleObject CreateAccessibilityInstance(){return new TabAccessible(this);}
    sealed class TabAccessible : ControlAccessibleObject {
        readonly DockHandle tab;
        public TabAccessible(DockHandle owner):base(owner){tab=owner;}
        public override string DefaultAction {get{return "展开手机";}}
        public override void DoDefaultAction(){if(tab.Visible)tab.BeginInvoke(tab.take);}
    }
    public void Park(Rectangle target,bool left,int dpi){
        if(Visible&&target==dock)return;
        dock=target;
        int delta=12*dpi/96;
        peek=new Rectangle(dock.X-(left?0:delta),dock.Y,dock.Width+delta,dock.Height);
        amount=0;hover=false;travel=0;time.Restart();movement.Start(0,0,0);
        Frame();
        if(!Visible)Show();
    }
    public void Retract(){timer.Stop();time.Stop();Hide();}
    protected override void Dispose(bool disposing){if(disposing)timer.Dispose();base.Dispose(disposing);}
    void HoverTo(bool next){
        if(hover==next||!Visible)return;
        hover=next;travel=Animate?(hover?162:128):0;path.Clear();last=gap=0;
        movement.Start(amount,hover?1:0,travel);
        time.Restart();timer.Interval=15;Frame();
    }
    void Frame(){
        var ms=time.Elapsed.TotalMilliseconds;
        amount=movement.At(ms);
        var rect=WindowMotion.Between(dock,peek,amount);
        if(Bounds!=rect){
            Bounds=rect;
            Round(this,Width,Height,Width);
            Invalidate();
        }
        if(travel>0){
            gap=Math.Max(gap,(int)ms-last);last=(int)ms;
            if(path.Count<40)path.Add(new[]{last,Width,Height});
            if(ms>=travel){
                travel=0;
                report(new {type="motion",kind=hover?"peek":"retract",frames=path.Count,ms=last,maxGap=gap,path=path});
            }
        }
        var animate=Animate;
        Opacity=SystemInformation.HighContrast?1:.80+amount*.18+(animate&&!hover?.04*Math.Sin(ms*.0022):0);
        if(animate&&(!hover||amount<1)){timer.Interval=ms<170?15:100;timer.Start();}
        else timer.Stop();
    }
    public static void Round(Form form,int width,int height,int diameter){
        int d=Math.Max(1,Math.Min(diameter,Math.Min(width,height)));
        var old=form.Region;
        using(var p=new GraphicsPath()){
            p.AddArc(0,0,d,d,180,90);p.AddArc(width-d,0,d,d,270,90);
            p.AddArc(width-d,height-d,d,d,0,90);p.AddArc(0,height-d,d,d,90,90);
            p.CloseFigure();form.Region=new Region(p);
        }
        if(old!=null)old.Dispose();
    }
    protected override void OnPaint(PaintEventArgs e){
        base.OnPaint(e);
        var g=e.Graphics;g.SmoothingMode=SmoothingMode.AntiAlias;
        int x=Width/2,y=Height/2;
        using(var grad=new LinearGradientBrush(ClientRectangle,Color.FromArgb(72,109,157),BackColor,90f))
            g.FillRectangle(grad,ClientRectangle);
        using(var line=new Pen(Color.FromArgb(238,246,255),Math.Max(3,Height/18))){
            line.StartCap=line.EndCap=LineCap.Round;
            g.DrawLine(line,x,y-Height/7,x,y+Height/7);
        }
        g.FillEllipse(Brushes.LightCyan,x-2,y-Height/3,4,4);
    }
}
