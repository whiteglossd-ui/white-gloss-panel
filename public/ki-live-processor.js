/* global AudioWorkletProcessor, sampleRate, registerProcessor */
// Preserve fractional source samples across render blocks (44.1/48 kHz devices).
class MiraMicrophone extends AudioWorkletProcessor {
  constructor(){
    super();
    this.ratio=sampleRate/24000;
    this.remaining=this.ratio;this.sum=0;this.index=0;this.frame=new Int16Array(720);
  }
  process(inputs){
    const channel=inputs[0]?.[0];
    if(!channel)return true;
    for(const sample of channel){
      let weight=1;
      while(weight>0.000001){
        const used=Math.min(this.remaining,weight);
        this.sum+=sample*used;this.remaining-=used;weight-=used;
        if(this.remaining<0.000001){
          const value=Math.max(-1,Math.min(1,this.sum/this.ratio));
          this.frame[this.index++]=Math.round(value*(value<0?32768:32767));
          this.sum=0;this.remaining=this.ratio;
          if(this.index===this.frame.length){
            this.port.postMessage(this.frame.buffer,[this.frame.buffer]);
            this.frame=new Int16Array(720);this.index=0;
          }
        }
      }
    }
    return true;
  }
}
registerProcessor('mira-microphone',MiraMicrophone);
