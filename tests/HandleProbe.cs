using System;
using System.Drawing;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Forms;
using System.Web.Script.Serialization;

// Off-screen WinForms component test, with no OS pointer movement or real keyboard input.
static class HandleProbe {
    [DllImport("user32.dll")] static extern bool SystemParametersInfo(uint action,uint param,out int result,uint flags);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [STAThread] static int Main(){
        int enabled;
        if(!SystemParametersInfo(0x1042,0,out enabled,0))return 2;
        bool reduced=SystemInformation.HighContrast||enabled==0;
        if(DockHandle.Animate==reduced)return 3;
        if(reduced){Console.WriteLine("reduced");return 0;}
        var json=new JavaScriptSerializer();
        int stage=0;
        var guard=new Timer {Interval=3500};
        DockHandle handle=null;
        Action<string> mouse=method=>typeof(Control).GetMethod(method,BindingFlags.Instance|BindingFlags.NonPublic)
            .Invoke(handle,new object[]{EventArgs.Empty});
        int result=4;
        handle=new DockHandle(()=>{},sample=>{
            Console.WriteLine(json.Serialize(sample));
            if(GetForegroundWindow()==handle.Handle){result=5;Application.ExitThread();return;}
            if(stage==0&&handle.Width==34){
                stage=1;handle.BeginInvoke(new Action(()=>mouse("OnMouseLeave")));
            }else if(stage==1&&handle.Width==22){
                result=0;Application.ExitThread();
            }
        });
        guard.Tick+=delegate{Application.ExitThread();};
        guard.Start();
        handle.Park(new Rectangle(-30000,-30000,22,64),true,96);
        handle.BeginInvoke(new Action(()=>mouse("OnMouseEnter")));
        Application.Run();
        guard.Dispose();handle.Dispose();
        return result;
    }
}
