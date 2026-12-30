using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Net;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using Microsoft.Web.WebView2.Core;

// Applies only to untrusted browsing and playback surfaces. The local shell has its own environment.
static class WebSurface {
    public static CoreWebView2EnvironmentOptions Options(string proxy){
        if(!Regex.IsMatch(proxy??"", @"\Ahttp://127\.0\.0\.1:[1-9]\d{0,4}\z"))throw new ArgumentException();
        return new CoreWebView2EnvironmentOptions("--proxy-server="+proxy+" --proxy-bypass-list=<-loopback> --disable-quic --force-webrtc-ip-handling-policy=disable_non_proxied_udp");
    }
    public static bool Public(string address){
        Uri u;
        return Uri.TryCreate(address,UriKind.Absolute,out u)&&(u.Scheme=="https"||u.Scheme=="http")
            &&u.IsDefaultPort&&u.UserInfo.Length==0&&!u.IsLoopback&&u.HostNameType==UriHostNameType.Dns
            &&u.Host.Contains(".")&&!Regex.IsMatch(u.Host,@"(^|\.)(localhost|localdomain|local|lan|home|internal|onion|invalid)\.*$",RegexOptions.IgnoreCase);
    }
    // Resolve the outer URL before navigating. A redirect from an HTTPS document to HTTP
    // can be rejected before WebResourceRequested gets the chance to inspect that hop.
    public static string MusicUrl(string location){
        Uri u;
        if(!Public(location)||!Uri.TryCreate(location,UriKind.Absolute,out u)||
           !Regex.IsMatch(u.Host,@"\Am[a-z0-9-]*\.music\.126\.net\z")||u.Fragment.Length!=0)
            throw new InvalidDataException();
        return new UriBuilder(u){Scheme="https",Port=-1}.Uri.AbsoluteUri;
    }
    public static async Task<string> ResolveMusic(string address,string proxy){
        var request=(HttpWebRequest)WebRequest.Create(address);
        request.Method="HEAD";
        request.AllowAutoRedirect=false;
        request.Proxy=new WebProxy(proxy,false);
        request.UserAgent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36";
        using(var timeout=new System.Threading.CancellationTokenSource(4500))
        using(timeout.Token.Register(request.Abort))
        using(var response=(HttpWebResponse)await request.GetResponseAsync()){
            switch((int)response.StatusCode){
                case 301:case 302:case 303:case 307:case 308:
                    return MusicUrl(response.Headers[HttpResponseHeader.Location]);
                default:throw new InvalidDataException();
            }
        }
    }
    public static void Protect(CoreWebView2 core,string localAudio=null,string audioDocument=null,string audioSource=null){
        var s=core.Settings;
        s.AreHostObjectsAllowed=false;s.IsWebMessageEnabled=false;s.AreDevToolsEnabled=false;
        s.IsPasswordAutosaveEnabled=false;s.IsGeneralAutofillEnabled=false;
        s.AreDefaultContextMenusEnabled=false;s.AreDefaultScriptDialogsEnabled=false;s.IsStatusBarEnabled=false;
        core.PermissionRequested+=(o,e)=>e.State=CoreWebView2PermissionState.Deny;
        core.DownloadStarting+=(o,e)=>e.Cancel=true;
        core.LaunchingExternalUriScheme+=(o,e)=>e.Cancel=true;
        core.NavigationStarting+=(o,e)=>{if(!Public(e.Uri)&&!(audioDocument!=null&&e.Uri==audioDocument))e.Cancel=true;};
        core.FrameNavigationStarting+=(o,e)=>{if(!Public(e.Uri)&&e.Uri!="about:blank"&&e.Uri!="about:srcdoc")e.Cancel=true;};
        core.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All,CoreWebView2WebResourceRequestSourceKinds.All);
        core.WebResourceRequested+=(o,e)=>{
            string url=e.Request.Uri;
            if(audioDocument!=null){
                if(url==audioDocument&&e.Request.Method=="GET"){
                    var bytes=System.Text.Encoding.UTF8.GetBytes("<!doctype html><meta charset=utf-8><audio autoplay preload=auto src='"+WebUtility.HtmlEncode(audioSource)+"'></audio>");
                    e.Response=core.Environment.CreateWebResourceResponse(new MemoryStream(bytes),200,"OK","Content-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer");
                    return;
                }
                Uri u;
                bool allow=localAudio!=null?url==localAudio:
                    Public(url)&&Uri.TryCreate(url,UriKind.Absolute,out u)&&u.Scheme=="https"&&
                    Regex.IsMatch(u.Host,@"\Am[a-z0-9-]*\.music\.126\.net\z");
                if(url!="about:blank"&&(!allow||e.Request.Method!="GET"&&e.Request.Method!="HEAD"))
                    e.Response=core.Environment.CreateWebResourceResponse(null,403,"Blocked","");
                return;
            }
            if(!Public(url)&&!url.StartsWith("data:")&&!url.StartsWith("blob:")&&url!="about:blank")
                e.Response=core.Environment.CreateWebResourceResponse(null,403,"Blocked","");
        };
    }
    public sealed class Rect {
        public double x {get;set;} public double y {get;set;} public double w {get;set;} public double h {get;set;}
        public double seconds {get;set;}
    }
    public const string VideoJS=@"(()=>{const v=Array.from(document.querySelectorAll('video')).filter(v=>v.readyState>=2&&v.videoWidth&&v.getClientRects().length).sort((a,b)=>Number(a.paused)-Number(b.paused))[0];
      if(!v||document.hidden||(AUTO&&(v.paused||v.ended||v.seeking)))return null;
      const r=v.getBoundingClientRect();return {seconds:v.currentTime,x:r.left/innerWidth,y:r.top/innerHeight,w:r.width/innerWidth,h:r.height/innerHeight}})()";
    public static async Task<object> Frame(CoreWebView2 core,string ticket,bool auto,Func<bool> allowed=null){
        if(allowed!=null&&!allowed())throw new InvalidOperationException();
        var serializer=new JavaScriptSerializer();
        var rect=serializer.Deserialize<Rect>(await core.ExecuteScriptAsync(VideoJS.Replace("AUTO",auto?"true":"false")));
        if(rect==null||allowed!=null&&!allowed())throw new InvalidOperationException();
        string jpeg=await Capture(core,rect);
        if(allowed!=null&&!allowed())throw new InvalidOperationException();
        if(auto&&await core.ExecuteScriptAsync(VideoJS.Replace("AUTO","true"))=="null")throw new InvalidOperationException();
        if(allowed!=null&&!allowed())throw new InvalidOperationException();
        return new {request=ticket,seconds=rect.seconds,source="player",jpeg=jpeg};
    }
    public static async Task<string> Capture(CoreWebView2 core,Rect area){
        using(var stream=new MemoryStream()){
            await core.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png,stream);
            stream.Position=0;
            return await Task.Run(()=>{
                using(var im=Image.FromStream(stream)){
                    var rect=new Rectangle(0,0,im.Width,im.Height);
                    if(area!=null)rect=Rectangle.Intersect(rect,new Rectangle((int)(area.x*im.Width),(int)(area.y*im.Height),(int)(area.w*im.Width),(int)(area.h*im.Height)));
                    if(rect.Width<90||rect.Height<48)throw new InvalidOperationException();
                    double scale=Math.Min(1,(area==null?1440.0:768.0)/Math.Max(rect.Width,rect.Height));
                    var codec=ImageCodecInfo.GetImageEncoders().First(c=>c.FormatID==ImageFormat.Jpeg.Guid);
                    using(var bitmap=new Bitmap((int)(rect.Width*scale),(int)(rect.Height*scale))){
                        using(var g=Graphics.FromImage(bitmap)){
                            g.InterpolationMode=System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
                            g.DrawImage(im,new Rectangle(0,0,bitmap.Width,bitmap.Height),rect,GraphicsUnit.Pixel);
                        }
                        foreach(long q in new long[]{82,68,52,36,24}){
                            using(var dest=new MemoryStream())
                            using(var options=new EncoderParameters(1)){
                                options.Param[0]=new EncoderParameter(Encoder.Quality,q);
                                bitmap.Save(dest,codec,options);
                                if(dest.Length<=(area==null?1150000:120000))return Convert.ToBase64String(dest.GetBuffer(),0,(int)dest.Length);
                            }
                        }
                    }
                }
                throw new InvalidOperationException();
            });
        }
    }
}
