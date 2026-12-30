using System;
using System.Drawing;

// All arguments and results are physical pixels, including negative desktop origins.
public static class WindowFit {
    public static Size SizeFor(Rectangle area,int width,int height,int dpi){
        double ratio=Math.Min(Math.Max(96,dpi)/96.0,Math.Min(area.Width/(double)width,area.Height/(double)height));
        return new Size(Math.Max(1,(int)(width*ratio)),Math.Max(1,(int)(height*ratio)));
    }
    public static Rectangle Place(Rectangle area,Point anchor,Size size){
        int w=Math.Min(area.Width,size.Width),h=Math.Min(area.Height,size.Height);
        return new Rectangle(Math.Max(area.Left,Math.Min(anchor.X,area.Right-w)),
            Math.Max(area.Top,Math.Min(anchor.Y,area.Bottom-h)),w,h);
    }
    public static Rectangle Fold(Rectangle area,Rectangle phone,int dpi){
        var size=SizeFor(area,22,64,dpi);
        bool left=phone.Left+phone.Width/2<area.Left+area.Width/2;
        return Place(area,new Point(left?area.Left:area.Right-size.Width,phone.Top+72),size);
    }
}
