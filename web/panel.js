import {mountPhone} from './phone.js'
import {focusSetting} from './shell.js'
import {createIcons, House,AlarmClock,NotebookPen,Globe2,Library,Signal,Wifi,BatteryFull,Pin,Plus,Archive,FileText,Search,Smartphone,ChevronLeft,ChevronRight,ShieldAlert,Pencil,Trash2,Check,Orbit,BookOpen,UserRound,Fingerprint,Layers,CalendarDays,MessageCircle,Image,Gamepad2,Compass,Smile,Send,RotateCcw,Music2,Images,Footprints,Moon,Sun,Palette,Settings2,Heart,Play,Pause,SkipForward,SkipBack,Square,Camera,Mail,Coffee,X,Waves,ShoppingBag,TvMinimalPlay,GalleryVerticalEnd,Sparkles,Monitor,RotateCw,Film,FolderOpen,Bookmark,Clapperboard,Volume2,VolumeX,ArrowUp,ArrowDown,LayoutGrid,Ellipsis,PlusCircle,Download,SlidersHorizontal,Maximize,ScreenShare,FolderPlus,Scan,Link,Minimize,SmartphoneCharging,Upload,LibraryBig,MonitorPlay,CloudSun,ArrowLeft,ArrowRight} from 'lucide'
import {layout,style} from 'pocket:skin'
export default {panels:{phone:{mount}}}
export async function mount(ctx){
  const host=ctx.root.ownerDocument.createElement('div')
  ctx.root.replaceChildren(host)
  const root=host.attachShadow({mode:'open'})
  root.innerHTML='<style>'+style+'</style><div class="panel'+(ctx.desktop?' native':'')+'"><div class="row"><span id="phase"></span><button id="take" class="primary"><i data-lucide="smartphone"></i><span>掏出手机</span></button></div>'+(ctx.desktop?'':focusSetting())+'<p id="measure" class="muted"></p>'+layout+'<p id="source" class="muted"></p><details><summary>工具回执</summary><p id="cost"></p><pre id="json"></pre></details></div>'
  const icons={House,AlarmClock,NotebookPen,Globe2,Library,Signal,Wifi,BatteryFull,Pin,Plus,Archive,FileText,Search,Smartphone,ChevronLeft,ChevronRight,ShieldAlert,Pencil,Trash2,Check,Orbit,BookOpen,UserRound,Fingerprint,Layers,CalendarDays,MessageCircle,Image,Gamepad2,Compass,Smile,Send,RotateCcw,Music2,Images,Footprints,Moon,Sun,Palette,Settings2,Heart,Play,Pause,SkipForward,SkipBack,Square,Camera,Mail,Coffee,X,Waves,ShoppingBag,TvMinimalPlay,GalleryVerticalEnd,Sparkles,Monitor,RotateCw,Film,FolderOpen,Bookmark,Clapperboard,Volume2,VolumeX,ArrowUp,ArrowDown,LayoutGrid,Ellipsis,PlusCircle,Download,SlidersHorizontal,Maximize,ScreenShare,FolderPlus,Scan,Link,Minimize,SmartphoneCharging,Upload,LibraryBig,MonitorPlay,CloudSun,ArrowLeft,ArrowRight}
  await mountPhone(root,(method,arg={})=>ctx.invoke(method,[arg]),{
    desktop:!!ctx.desktop,
    icons:root=>createIcons({icons,root}),
    listen:handler=>ctx.stream({message:text=>handler(JSON.parse(text))})
  })
}
