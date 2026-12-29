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

    Size Fit(Rectangle area){
        try{if(IsHandleCreated)dpi=Math.Max(96,(int)GetDpiForWindow(Handle));}
        catch(EntryPointNotFoundException){}
        bool vertical=Shape=="portrait";
        int width=vertical?widths[scale]:Shape=="landscape"?640:960;
        int height=vertical?heights[scale]:width*9/16;
        double fit=Math.Min(dpi/96.0,Math.Min(area.Width/(double)width,area.Height/(double)(height+36)));
        bar.Height=(int)(36*fit);
        foreach(Control b in bar.Controls)if(b is Button)b.Width=(int)(53*fit);
        Padding=new Padding(Math.Max(1,(int)(2*fit)));
        return new Size((int)(width*fit),(int)((height+36)*fit));
    }
    double Zoom(int width){
        return Math.Max(.4,width*96.0/dpi/(Shape=="portrait"?400:Shape=="landscape"?640:960));
    }
    void ChangeShape(string next){
        if(next=="rotate")next=shapes[(Array.IndexOf(shapes,Shape)+1)%3];
        if(closing||Array.IndexOf(shapes,next)<0)return;
        var center=new Point(Left+Width/2,Top+Height/2);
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
        base.WndProc(ref m);
        if((m.Msg==0x02E0||m.Msg==0x007E)&&IsHandleCreated&&!closing)
            BeginInvoke(new Action(()=>{if(!folded)anchor=Location;Arrange(true);}));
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
