import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { RoomTone } from "../lib/types";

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

let office:Buffer|null|undefined;
export function officeTrack() {
  if (office!==undefined) return office;
  try {
    const file=readFileSync(join(process.cwd(),"public","samples","office.wav"));
    if (file.readUInt16LE(20)!==1 || file.readUInt16LE(22)!==1 || file.readUInt32LE(24)!==8000 ||
        file.readUInt16LE(34)!==16 || file.toString("ascii",36,40)!=="data" || file.length!==336044) throw Error();
    office=file.subarray(44);
  } catch {
    console.error("Office ambience unavailable. Continuing with clean speech.");
    office=null;
  }
  return office;
}

/** One cursor per call. Lower the same continuous office bed under speech. */
export function createRoomTone(level:RoomTone,offset=Math.random()) {
  const track=level && officeTrack();
  if (!track) return;
  const volume=level==="clear" ? 0.36 : level==="soft" ? 0.1 : 0.21;
  let position=Math.floor(offset*track.length/2)*2;
  let gain=0;
  return (input:Buffer,speaking=true)=>{
    const output=Buffer.allocUnsafe(input.length);
    const target=volume*(speaking ? 0.60 : 1);
    for (let i=0;i<input.length;i++) {
      if (position>=track.length) position=0;
      gain+=(target-gain)*0.005;
      const voice=decodeMuLaw(input[i]);
      const headroom=1-Math.abs(voice)/32124;
      output[i]=encodeMuLaw(voice+track.readInt16LE(position)*gain*headroom);
      position+=2;
    }
    return output;
  };
}
