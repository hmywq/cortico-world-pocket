// Original, resolution-independent artwork. Palette follows the existing four wallpapers.
const repeat=(n,draw)=>Array.from({length:n},(_,i)=>draw(i)).join('')
const star=(x,y,r)=>'<path transform="translate('+x+' '+y+') scale('+r+')" d="M0-6Q.4-.5 4 0Q.4.5 0 6Q-.4.5-4 0Q-.4-.5 0-6" fill="#fffce8"/>'
const skyline=repeat(45,i=>{
 const h=5+(i*i*13+35*i)%27,x=i*9-12
 return '<g transform="translate('+x+' '+(576-h)+')"><path fill="var(--deep)" d="M0 0h8v'+h+'H0z"/>'+
   repeat(3,j=>'<path stroke="#ffe6ad" opacity="'+((i*j*7)%9)/10+'" d="M2 '+(3+j*4)+'h2m1 0h1"/>')+'</g>'
})
export const horizon=`<svg class="wallArt" viewBox="0 0 360 780" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
<defs>
<linearGradient id="p-sky" x1="0" y1="0" x2=".17" y2=".79">
<stop stop-color="var(--deep)"/><stop stop-color="var(--zenith)" offset=".36"/>
<stop stop-color="var(--far)" offset=".71"/><stop stop-color="var(--rim)" offset=".94"/><stop stop-color="#ffedcf" offset="1"/>
</linearGradient>
<linearGradient id="p-tide" x2="0" y2="1"><stop stop-color="var(--rim)"/><stop offset=".28" stop-color="var(--sea)"/><stop offset="1" stop-color="var(--deep)"/></linearGradient>
<linearGradient id="p-wisp" x2=".2" y2="1"><stop stop-color="#fff" stop-opacity=".04"/><stop offset=".9" stop-color="var(--ray)" stop-opacity=".64"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
<radialGradient id="p-moon"><stop stop-color="#fffdf1"/><stop offset=".35" stop-color="#fff4dd" stop-opacity=".6"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
<linearGradient id="p-back" x2=".5" y2="1"><stop stop-color="#98f6ff"/><stop offset=".19" stop-color="#4995d7"/><stop offset=".63" stop-color="#364795"/><stop offset="1" stop-color="#232a66"/></linearGradient>
</defs>
<path fill="url(#p-sky)" d="M-300 0H700V780H-300z"/>
<path fill="url(#p-wisp)" d="M-64 73Q110 407 237 201T445 57V150Q243 225 193 310T-64 128Z"/>
<path fill="url(#p-wisp)" opacity=".6" d="M-30 78Q160 513 380 119V276Q118 461-30 172Z"/>
<circle fill="url(#p-moon)" cx="238" cy="400" r="167"/><circle fill="#fff9e9" cx="238" cy="400" r="68"/>
${repeat(148,i=>'<circle cx="'+(i*127%359)+'" cy="'+((i*i+75*i)%500)+'" r="'+(.32+i%5*.13)+'" fill="white" opacity="'+(.28+i%7*.1)+'"/>')}
${repeat(17,i=>star((i*87+21)%351,12+(i*217%464),.42+i%5*.12))}
<g fill="none" stroke="#fff5eb" stroke-linecap="round" opacity=".72"><path d="M-3 375l129-66m-61 47 20-10m207-44 91-48m-85 118 48-25"/><path d="M66 388l16-8m-38 7 63-32" opacity=".5"/></g>
<path fill="#ffebdc" d="M-8 476Q44 474 72 484L122 490H0M233 446Q289 445 313 425Q357 394 380 417V449Z"/>
<path fill="var(--far)" opacity=".8" d="M-20 419Q34 419 63 464Q16 459 127 481H-20M245 443Q281 443 314 429Q348 406 378 413V446Z"/>
<g transform="translate(10 403) rotate(-9 170 37)">
<path fill="url(#p-back)" d="M35 54C48 10 119-19 196 16C233 32 257 43 278 24Q277 7 262-7Q285-8 294 11Q307-5 334-2Q315 4 308 22Q297 32 286 30C259 91 136 109 63 79Q29 70 35 54Z"/>
<path fill="#d9faff" d="M35 57C70 75 120 50 167 62Q221 71 260 51C183 106 66 99 35 62Z"/>
<path fill="#89c7e1" d="M95 65Q113 89 174 84Q119 97 61 72Z"/>
<path fill="url(#p-back)" d="M140 52Q170 49 191 73Q204 89 241 100Q181 105 153 76Z"/>
<path fill="#aaf1fa" d="M48 32Q93-5 157 7Q102 6 48 32M155 18L180 24L164 25Z"/>
<circle cx="74" cy="49" r="3.2" fill="#0f1948"/><circle cx="73" cy="48" r="1.3" fill="white"/>
${repeat(29,i=>star(85+i*5.1,31+Math.sin(i*.5)*9+Math.floor(i/3),.16+(i%7)*.048))}
</g>
<path fill="var(--far)" d="M0 505L30 509L76 535L121 547L171 566L231 539L265 534L330 501L360 511V600H0Z"/>
<path fill="var(--sea)" d="M0 522Q111 585 164 569L226 562L309 532L367 522V591H0Z"/>
${skyline}
<path fill="url(#p-tide)" d="M0 576H360V780H0Z"/>
${repeat(113,i=>'<path opacity="'+(.16+i%5*.13)+'" d="M'+((i*59)%358)+' '+(577+(i*i*7)%138)+'h'+(3+i%13)+'" stroke="#fff8dc" stroke-linecap="round"/>')}
<path fill="var(--deep)" d="M0 565Q38 568 72 606L148 638L0 665ZM360 544L318 574L341 579L278 605L333 603L300 612L360 624Z"/>
<g transform="translate(181 604)"><path d="M-10 1H11L7 4H-5ZM0-25V-1H-9Q-1-15 0-25" fill="var(--deep)"/><path d="M1-20V-1H9Q4-8 1-20" fill="#fff7de"/></g></svg>`
