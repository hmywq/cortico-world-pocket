using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Windows.Forms;

sealed partial class PocketPhone {
    readonly string page;
    readonly string[] shapes={"portrait","landscape","theater"};
    readonly Button shapeButton=new Button();
    public string Shape="portrait";
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr handle);
    int dpi=96;
    public int PhoneDpi {get{return dpi;}}

    // Keep the second player live, with only its restore button visible while merged.
    readonly Button guestTab=new Button {FlatStyle=FlatStyle.Flat,BackColor=Color.FromArgb(46,43,87),
        ForeColor=Color.White,Cursor=Cursors.Hand,Visible=false,AccessibleName="展开同步副屏"};
    string seatId;
    bool compact;
    public void Seat(string id,string name){
        if(closing||id==seatId)return;
        seatId=id;
        if(guestTab.Parent==null){
            Controls.Add(guestTab);guestTab.FlatAppearance.BorderSize=0;
            guestTab.Click+=delegate{compact=false;Arrange(false);};
        }
        guestTab.Text="●  "+name+" 同看中    展开 ›";
        compact=id!=null;Arrange(false);
    }
    public void CollapseSeat(){
        if(seatId!=null){compact=true;Arrange(false);}
    }
    void FitSeat(){
        guestTab.Visible=compact&&!folded;
        if(!guestTab.Visible)return;
        int w=Math.Min(Width-10,192*dpi/96),h=36*dpi/96;
        guestTab.Bounds=new Rectangle(Width-w-5,4,w,h);
        guestTab.BringToFront();
        var full=Region;
        Region=new Region(guestTab.Bounds);
        if(full!=null)full.Dispose();
    }
    Size Fit(Rectangle area){
        try{if(IsHandleCreated)dpi=Math.Max(96,(int)GetDpiForWindow(Handle));}
        catch(EntryPointNotFoundException){}
        bool vertical=Shape=="portrait";
        int width=vertical?widths[scale]:Shape=="landscape"?640:960;
        int height=vertical?heights[scale]:width*9/16;
        var size=WindowFit.SizeFor(area,width,height+36,dpi);
        double fit=size.Width/(double)width;
        bar.Height=(int)(36*fit);
        foreach(Control b in bar.Controls)if(b is Button)b.Width=(int)(53*fit);
        Padding=new Padding(Math.Max(1,(int)(2*fit)));
        return size;
    }
    double Zoom(int width){
        return Math.Max(.4,width*96.0/dpi/(Shape=="portrait"?400:Shape=="landscape"?640:960));
    }
    void ChangeShape(string next){
        if(next=="rotate")next=shapes[(Array.IndexOf(shapes,Shape)+1)%3];
        if(closing||Array.IndexOf(shapes,next)<0)return;
        var center=new Point(full.Left+full.Width/2,full.Top+full.Height/2);
        Shape=next;
        if(!folded){
            var area=Screen.FromPoint(center).WorkingArea;
            var size=Fit(area);
            anchor=new Point(Clamp(center.X-size.Width/2,area.Left,area.Right-size.Width),
                Clamp(center.Y-size.Height/2,area.Top,area.Bottom-size.Height));
        }
        Arrange(true);
    }
    protected override void WndProc(ref Message m){
        // A click inside the open phone can activate text input. Showing the window cannot.
        if(m.Msg==0x0021){m.Result=new IntPtr(painted&&!folded&&!Quiet?1:3);return;}
        base.WndProc(ref m);
        if((m.Msg==0x02E0||m.Msg==0x007E)&&IsHandleCreated&&!closing&&!frames.Enabled&&!moving)
            BeginInvoke(new Action(()=>{
                // DPI changes can arrive during an edge glide. Never persist an intermediate anchor.
                if(!closing&&!frames.Enabled&&!moving)Arrange(false);
            }));
    }
    protected override bool ProcessCmdKey(ref Message msg,Keys key){
        if(key==(Keys.Control|Keys.R)){ChangeShape("rotate");return true;}
        if(key==Keys.Escape&&browser!=null){LeaveBrowser(true);return true;}
        return base.ProcessCmdKey(ref msg,key);
    }
    void ChooseMovies(){
        using(var picker=new FolderBrowserDialog {Description="只读挂载影片目录",ShowNewFolderButton=false}){
            if(picker.ShowDialog(this)==DialogResult.OK)Report(new {type="picked-movies",folder=picker.SelectedPath});
        }
    }
}
