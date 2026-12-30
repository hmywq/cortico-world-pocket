using System;
using System.Drawing;

public sealed class WindowMotion {
    double start,target;
    int duration;
    public void Start(double from,double to,int ms){start=from;target=to;duration=ms;}
    public double At(double elapsed){
        if(duration<=0||elapsed>=duration)return target;
        if(elapsed<=0)return start;
        double remaining=1-elapsed/duration;
        return target+(start-target)*remaining*remaining*remaining;
    }
    public static Rectangle Between(Rectangle from,Rectangle to,double amount){
        return new Rectangle(Mix(from.X,to.X,amount),Mix(from.Y,to.Y,amount),
            Mix(from.Width,to.Width,amount),Mix(from.Height,to.Height,amount));
    }
    static int Mix(int from,int to,double amount){return from+(int)Math.Round((to-from)*amount);}
}
