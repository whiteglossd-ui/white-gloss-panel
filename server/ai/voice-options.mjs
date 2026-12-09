const supported=Object.freeze({
  gemini:Object.freeze(['Achernar','Aoede','Kore','Sulafat']),
  openai:Object.freeze(['marin','cedar','shimmer']),
  xai:Object.freeze(['eve'])
});
export function voiceOptions(provider){return supported[provider]??[];}
export function selectedVoice(provider,choice){
  const found=voiceOptions(provider);
  return found.includes(choice)?choice:found[0];
}
