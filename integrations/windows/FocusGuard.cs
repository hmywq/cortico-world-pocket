using System;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

// Only a category leaves this process. No hooks, keystrokes, titles or screen content.
public sealed class FocusGuard {
    [StructLayout(LayoutKind.Sequential)] struct Rect { public int left,top,right,bottom; }
    [StructLayout(LayoutKind.Sequential)] struct Monitor { public int size; public Rect area,work; public uint flags; }
    [StructLayout(LayoutKind.Sequential)] struct Input { public uint size,time; }
    [DllImport("shell32.dll")] static extern int SHQueryUserNotificationState(out int state);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref Input input);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h,out Rect r);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h,uint flags);
    [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr h,ref Monitor info);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h,StringBuilder name,int size);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
    static uint cachedPid;
    static bool pet;
    static bool IsHome(IntPtr window){
        var name=new StringBuilder(96);
        GetClassName(window,name,name.Capacity);
        switch(name.ToString()){
            case "Progman":case "WorkerW":case "Shell_TrayWnd":case "Shell_SecondaryTrayWnd":return true;
        }
        uint pid;
        GetWindowThreadProcessId(window,out pid);
        if(pid!=cachedPid){
            try{
                using(var p=Process.GetProcessById((int)pid)){
                    pet=String.Equals(p.ProcessName,"Coopanion",StringComparison.OrdinalIgnoreCase)||
                        String.Equals(p.ProcessName,"PocketPhone",StringComparison.OrdinalIgnoreCase);
                    cachedPid=pid;
                }
            }catch{return false;}
        }
        return pet;
    }
    public static bool Covers(int l,int t,int r,int b,int left,int top,int right,int bottom){
        return l<=left+2&&t<=top+2&&r>=right-2&&b>=bottom-2;
    }
    public static string Classify(int state,bool full,bool external,uint idle){
        if(state==3||external&&full)return "game";
        if(state<1||state>7)return "unknown";
        if(state!=5)return "busy";
        return external&&idle<30000?"work":"clear";
    }
    public static string Inspect(IntPtr h,int state,uint idle){
        if(state==3)return "game";
        if(h==IntPtr.Zero||IsIconic(h))return state==5?"unknown":Classify(state,false,false,0);
        if(IsHome(h))return Classify(state,false,false,0);
        Rect box;
        var screen=new Monitor{size=Marshal.SizeOf(typeof(Monitor))};
        if(!GetWindowRect(h,out box)||!GetMonitorInfo(MonitorFromWindow(h,2),ref screen))
            return state==5?"unknown":Classify(state,false,false,0);
        var a=screen.area;
        bool full=Covers(box.left,box.top,box.right,box.bottom,a.left,a.top,a.right,a.bottom);
        return Classify(state,full,true,idle>0x7fffffff?0:idle);
    }
    static string Sample(IntPtr h,Input input,bool valid){
        int state=0;
        try{
            if(SHQueryUserNotificationState(out state)!=0)state=0;
            uint idle=valid?unchecked((uint)Environment.TickCount-input.time):0;
            return Inspect(h,state,idle);
        }catch{return state==5?"unknown":Classify(state,false,false,0);}
    }
    public static string Read(){
        var h=GetForegroundWindow();
        var input=new Input{size=8};
        bool valid=GetLastInputInfo(ref input);
        return Sample(h,input,valid);
    }

    bool enabled=true,parked;
    public string Reason="unknown";
    public bool Enabled {
        get{return enabled;}
        set{enabled=value;if(!value)parked=false;}
    }
    public bool Quiet {get{return enabled&&parked;}}
    public bool HandleAllowed {get{return !enabled||Reason=="clear"||Reason=="work"||Reason=="manual";}}
    public void Observe(string reason){
        Reason=reason;
        if(enabled&&reason!="clear")parked=true;
    }
    public void TakeOver(){parked=false;Reason="manual";}
    // Only an explicit user gesture may keep the phone up over an already busy window.
    IntPtr owner;
    uint lastInput,takenAt;
    string takenReason;
    bool manual;
    public void Release(){manual=false;}
    public void Check(bool take,bool interacting){
        var h=GetForegroundWindow();
        var input=new Input{size=8};
        bool valid=GetLastInputInfo(ref input);
        var reason=Sample(h,input,valid);
        if(take||interacting&&reason!="game"){
            takenAt=unchecked((uint)Environment.TickCount);
            manual=true;owner=h;lastInput=input.time;takenReason=reason;TakeOver();return;
        }
        if(manual){
            if(reason=="clear"){owner=h;lastInput=input.time;takenReason=reason;return;}
            // Give the pointer time to travel from a non-activating tab to the opened window.
            uint age=unchecked((uint)Environment.TickCount-takenAt);
            if(owner==h&&reason==takenReason&&(age<1700||valid&&input.time==lastInput))return;
            manual=false;
        }
        Observe(reason);
    }
}
