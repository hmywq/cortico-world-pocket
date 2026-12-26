// Text-only configuration subset of cortico-world-surfing v0.4.2.
export const SURFING_DEFAULTS={
  bili:{maxSubtitleRetries:1,subtitleRetryDelayMs:750},
  search:{bili:false,tieba:true,moegirl:true,baike:true,nbnhhsh:false,maxResults:5}
}
export type SurfingConfigSection=typeof SURFING_DEFAULTS
