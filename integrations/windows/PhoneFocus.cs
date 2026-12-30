using System;
using System.Windows.Forms;

sealed partial class PocketPhone {
    readonly FocusGuard focus=new FocusGuard();
    readonly Timer observe=new Timer{Interval=300};
    bool painted;
    string lastPolicy;
    public bool Quiet {get{return focus.Quiet;}}
    void StartPhone(bool enabled,bool manual){
        // No visible cold-start frame. The first presentation waits for both checks and first paint.
        Hide();
        focus.Enabled=enabled;
        frames.Tick+=delegate{TickFrame();};
        observe.Tick+=delegate{RefreshFocus(false);};
        RefreshFocus(manual);
        observe.Start();ReadPipe();LoadPhone();
    }
    void RefreshFocus(bool take){
        if(closing)return;
        focus.Check(take,Visible&&ContainsFocus&&!folded);
        string policy=focus.Reason+":"+focus.Enabled+":"+focus.Quiet;
        if(policy==lastPolicy&&!take)return;
        lastPolicy=policy;
        if(core!=null)core.IsMuted=Quiet;
        if(Quiet&&browser!=null)browser.Silence();
        Report(new {type="focus",reason=focus.Reason,quiet=Quiet,enabled=focus.Enabled});
        // A normal work sample can mute immediately without cutting the final frames of a user fold.
        // A fullscreen, presentation or unknown sample must remove every surface immediately.
        if(!take&&folded&&frames.Enabled&&transition=="fold"&&focus.HandleAllowed)return;
        if(Quiet){
            folded=true;
            Park();PublishBounds();
        }else if(take){
            folded=false;
            if(!Visible||frames.Enabled)Reveal();
            Report(new {type="user-touch"});
        }else if(folded){
            Park();PublishBounds();
        }
    }
    void Painted(){
        if(closing||painted)return;
        RefreshFocus(false);
        painted=true;
        if(!folded)Reveal();else PublishBounds();
    }
    bool FocusCommand(string op){
        if(op=="takeover"){RefreshFocus(true);return true;}
        if(op=="guard-on"||op=="guard-off"){
            focus.Enabled=op=="guard-on";
            RefreshFocus(false);
            return true;
        }
        if(op=="fold"){Fold(true);return true;}
        if(op=="unfold"){
            // A model request can never reverse a deliberate or protected fold.
            RefreshFocus(false);
            return true;
        }
        return false;
    }
}
