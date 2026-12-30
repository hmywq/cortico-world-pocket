using System;
using System.Diagnostics;
using System.Drawing;
using System.Windows.Forms;

sealed partial class PocketPhone {
    readonly Timer frames=new Timer{Interval=15};
    readonly Stopwatch elapsed=new Stopwatch();
    readonly WindowMotion curve=new WindowMotion();
    Rectangle frameBox,destination,full,dock;
    double startAlpha,finishAlpha;
    bool leftSide;
    string transition;
    int frameCount,duration,largestGap,previousTick;
    Action completed;
    DockHandle tab;
    readonly System.Collections.Generic.List<int[]> path=new System.Collections.Generic.List<int[]>();

    void LayoutTarget(bool save){
        var area=Screen.FromPoint(anchor).WorkingArea;
        var next=WindowFit.Place(area,anchor,Fit(area));
        anchor=next.Location;
        dock=WindowFit.Fold(area,next,dpi);
        leftSide=dock.Left==area.Left;
        sizeButton.Text=names[scale];sizeButton.Visible=Shape=="portrait";
        shapeButton.Text=Shape=="portrait"?"横屏":Shape=="landscape"?"影院":"竖屏";
        shapeButton.AccessibleName="切到"+shapeButton.Text+" (Ctrl+R)";
        if(save)SavePosition();
        bool morph=painted&&Visible&&!folded&&full.Size!=next.Size&&!compact&&DockHandle.Animate;
        full=next;
        if(morph){
            // Shrink the old clip, commit the WebView layout once, then reveal the new clip.
            var mid=new Size(Math.Min(frameBox.Width,next.Width),Math.Min(frameBox.Height,next.Height));
            var center=new Rectangle(next.X+(next.Width-mid.Width)/2,next.Y+(next.Height-mid.Height)/2,mid.Width,mid.Height);
            Glide(center,.64,94,"resize-out",delegate{
                CommitSize();Glide(full,1,176,"resize-in",PublishBounds);
            });
        }else{
            CancelGlide();
            CommitSize();DrawBox(full);
            if(folded)Park();
            else if(Visible&&painted)Opacity=1;
            PublishBounds();
        }
    }
    void CommitSize(){
        Size=full.Size;
        if(core!=null)view.ZoomFactor=Zoom(full.Width);
        if(browser!=null)browser.LayoutBars(dpi);
    }
    void DrawBox(Rectangle box){
        frameBox=box;
        Location=box.Location;
        DockHandle.Round(this,box.Width,box.Height,Math.Max(14,Math.Min(box.Width,box.Height)/7));
        if(compact)FitSeat();
        else guestTab.Visible=false;
    }
    void CancelGlide(){
        frames.Stop();completed=null;elapsed.Reset();
    }
    void Glide(Rectangle to,double opacity,int ms,string kind,Action done){
        CancelGlide();
        origin=frameBox;destination=to;startAlpha=Opacity;finishAlpha=opacity;
        duration=DockHandle.Animate?ms:0;transition=kind;completed=done;
        frameCount=largestGap=previousTick=0;path.Clear();
        curve.Start(0,1,duration);elapsed.Start();
        if(duration==0)TickFrame();else frames.Start();
    }
    Rectangle origin;
    void TickFrame(){
        if(closing)return;
        int ms=(int)elapsed.ElapsedMilliseconds;
        largestGap=Math.Max(largestGap,ms-previousTick);previousTick=ms;
        double k=curve.At(ms);
        var box=WindowMotion.Between(origin,destination,k);
        if(frameBox!=box)DrawBox(box);
        Opacity=startAlpha+(finishAlpha-startAlpha)*k;
        frameCount++;
        if(path.Count<40)path.Add(new[]{ms,box.Width,box.Height});
        if(ms<duration)return;
        var done=completed;
        CancelGlide();
        Report(new {type="motion",kind=transition,ms=ms,frames=frameCount,maxGap=largestGap,path=path});
        if(done!=null)done();
    }
    void PublishBounds(){
        var b=folded?dock:full;
        Report(new {type="bounds",shape=Shape,x=b.X,y=b.Y,w=b.Width,h=b.Height,scale=scale,folded=folded,
            browser=core==null?0:core.BrowserProcessId,handle=tab.Visible,shown=Visible&&!folded&&painted});
    }
    void Park(){
        CancelGlide();Opacity=0;Hide();
        if(focus.HandleAllowed)tab.Park(dock,leftSide,dpi);
        else tab.Retract();
    }
    void Reveal(){
        if(!painted||folded||closing)return;
        var from=tab.Visible?tab.Bounds:dock;
        tab.Retract();
        if(!Visible){
            CancelGlide();CommitSize();
            DrawBox(from);Opacity=.25;TopMost=true;Show();
        }
        Glide(full,1,272,"unfold",PublishBounds);
    }
    void Fold(bool next){
        if(closing||folded==next)return;
        folded=next;
        if(next)focus.Release();
        if(!next){Reveal();return;}
        if(!Visible||focus.Quiet){Park();PublishBounds();return;}
        Glide(dock,.34,224,"fold",delegate{Park();PublishBounds();});
    }
}
