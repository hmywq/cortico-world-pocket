// Local-only public reading. Never relax denied DNS ranges.
export const SURFING_DEFAULTS={
  bili:{maxSubtitleRetries:1,subtitleRetryDelayMs:750},
  cache:{ttlMs:900000,maxBytes:32*1024*1024},
  reading:{maxSourceChars:300000},
  search:{bili:true,nbnhhsh:true,tieba:true,moegirl:true,baike:true,maxResults:5}
}
export type SurfingConfigSection=typeof SURFING_DEFAULTS
