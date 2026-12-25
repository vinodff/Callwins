// Vobiz frames use 8 kHz G.711 µ-law. Mix in linear PCM, preserving the
// frame length so interruption, playback receipts and timing are unchanged.
export function decodeMuLaw(byte:number) {
  const value=(~byte)&255;
  const magnitude=(((value&15)*8+132)<<((value>>4)&7))-132;
  return value&128 ? -magnitude : magnitude;
}

function encodeMuLaw(sample:number) {
  const biased=Math.min(32635,Math.abs(Math.round(sample)))+132;
  const exponent=24-Math.clz32(biased);
  const fraction=(biased>>(exponent+3))&15;
  return ((exponent<<4)|fraction) ^ (sample<0 ? 127 : 255);
}

/** Quiet, band-limited air noise under outbound speech only. No recorded voices. */
export function createRoomTone(random:()=>number=Math.random) {
  let air=0,low=0;
  return (input:Buffer)=>{
    const output=Buffer.allocUnsafe(input.length);
    for (let i=0;i<input.length;i++) {
      air+=0.42*((random()-0.5)*420-air);
      low+=0.09*(air-low);
      output[i]=encodeMuLaw(decodeMuLaw(input[i])+air-low);
    }
    return output;
  };
}
