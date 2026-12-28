const systemTheme=matchMedia('(prefers-color-scheme: dark)')
function applyTheme(){
 const mode=localStorage.getItem('mise-theme')||'system'
 const dark=mode==='dark'||mode==='system'&&systemTheme.matches
 document.documentElement.dataset.theme=dark?'dark':'light'
 document.querySelector('meta[name=theme-color]').content=dark?'#101b19':'#fafbf8'
}
systemTheme.addEventListener('change',applyTheme)
applyTheme()
