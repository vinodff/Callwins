import { randomInt, randomUUID, createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { createSpeechProvider } from "../lib-live/speech";
import { createRoomTone, decodeMuLaw } from "../lib-live/room-tone";

// Controlled Telugu listening comparisons. All scripts are synthetic. No
// telephone, customer data, recipient, CRM or WhatsApp capability is loaded.
const lines=[
  ["మేరా అండి. ఇంటర్వ్యూ విన్ ఏఐ అసిస్టెంట్‌ని.","మేరా అండి."],
  ["నేను ఏఐ అసిస్టెంట్‌ని అండి. సరే, సింపుల్‌గా చెప్తా.","సరే అండి, సింపుల్‌గా చెప్తా."],
  ["దేని గురించి చెప్పమంటారు?","ముందు ఏం తెలుసుకోవాలనుకుంటున్నారు?"],
  ["ఒకసారి మీ ప్రశ్నను మరలా వివరించగలరా?","సారీ అండి, సరిగ్గా అర్థం కాలేదు. ఇంకోసారి చెప్తారా?"],
  ["దయచేసి మీరు కోరుకున్న కాలవ్యవధిని తెలియజేయండి.","ప్రైస్ గురించేనా? ఎన్ని మినిట్స్‌కి అడుగుతున్నారు?"],
  ["మీరు కోరిన వివరాలను పంపించడానికి అనుమతి ఇస్తారా?","డీటెయిల్స్‌తో పాటు వెబ్‌సైట్ లింక్ ఈ నంబర్‌కే వాట్సాప్‌లో పంపనా అండి?"],
  ["మీ సమయానికి ధన్యవాదములు. శుభ దినం.","వెల్‌కమ్ అండి, బై!"],
];
const folder=resolve(process.argv[3] || ".taalpost/listening");
const keyFile=join(folder,"private-key.json");
const provider=createSpeechProvider();
type Vote="A"|"B"|"both"|"neither";
type Key={id:string;answers:{condition:string;candidate:"A"|"B"}[]};
function wav(input:Buffer) {
  const b=Buffer.alloc(44+input.length*2);
  b.write("RIFF");b.writeUInt32LE(b.length-8,4);b.write("WAVEfmt ",8);
  b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);
  b.writeUInt32LE(8000,24);b.writeUInt32LE(16000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);
  b.write("data",36);b.writeUInt32LE(input.length*2,40);
  input.forEach((v,i)=>b.writeInt16LE(decodeMuLaw(v),44+2*i));
  return "data:audio/wav;base64,"+b.toString("base64");
}
async function render(text:string,fast:boolean) {
  const fingerprint=createHash("sha256").update([text,fast,"v1",process.env.CARTESIA_VOICE_ID_TE || process.env.CARTESIA_VOICE_ID].join("|")).digest("hex");
  const file=join(folder,fingerprint+".ulaw");
  if (existsSync(file)) return readFileSync(file);
  const chunks:Buffer[]=[];
  for await (const chunk of provider.synthesize(text,"Telugu",AbortSignal.timeout(12000),fast?"conversational":undefined)) chunks.push(chunk);
  const clip=Buffer.concat(chunks);
  if (clip.length<2000 || !clip.some(value=>Math.abs(decodeMuLaw(value))>300)) throw Error("Check synthesized audio.");
  writeFileSync(file,clip);
  return clip;
}
function surround(input:Buffer,office:boolean,offset:number) {
  const mix=createRoomTone(office,offset);
  if (office && !mix) throw Error("Office sample missing.");
  const silence=Buffer.alloc(2600,255);
  return Buffer.concat([mix?.(silence,false) ?? silence,mix?.(input,true) ?? input,mix?.(silence,false) ?? silence]);
}
async function prepare() {
  if (existsSync(keyFile)) throw Error("Review already prepared. Keep its key or use a fresh directory.");
  mkdirSync(folder,{recursive:true});
  const pairs:{condition:string;a:string;b:string}[]=[];
  for (const [index,[a,b]] of lines.entries()) {
    const before=await render(a,true),normal=await render(b,false),after=await render(b,true);
    pairs.push({condition:"wording",a:wav(before),b:wav(after)});
    pairs.push({condition:"pace",a:wav(normal),b:wav(after)});
    if (index<6) pairs.push({condition:"ambience",a:wav(surround(after,false,index/7)),b:wav(surround(after,true,index/7))});
  }
  const keys:Key[]=[];
  for(let i=1;i<=3;i++) {
    const key:Key={id:randomUUID(),answers:[]};
    const rows=[...pairs];
    const blind=[];
    while(rows.length) {
      const [p]=rows.splice(randomInt(rows.length),1);
      const reverse=!!randomInt(2);
      key.answers.push({condition:p.condition,candidate:reverse?"A":"B"});
      blind.push(reverse?[p.b,p.a]:[p.a,p.b]);
    }
    keys.push(key);
    writeFileSync(join(folder,"listener-"+i+".html"),page(key.id,blind));
  }
  writeFileSync(keyFile,JSON.stringify(keys),{flag:"wx"});
  console.log("20 pairs prepared for each of three listeners. Keep the key separate.");
}
function page(id:string,pairs:string[][]) {
  return `<!doctype html><html lang="te"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>మేరా · వాయిస్ టెస్ట్</title><style>body{font:18px/1.7 system-ui;color:#193340;background:#f4f8f7;margin:5vw auto;padding:0 18px;max-width:680px}h1{font-size:28px}main{background:white;padding:22px;border-radius:16px}audio{display:block;width:100%}button,a{font:inherit;color:white;background:#075b55;border:0;border-radius:10px;padding:10px 16px;margin:6px 3px;cursor:pointer}button:disabled{opacity:.46}button:focus-visible{outline:4px solid orange}label{display:block;margin:1em 0}progress{width:100%;accent-color:#075b55}</style>
  <h1>మేరా ఎలా మాట్లాడితే బాగుంటుంది?</h1><p>రెండూ పూర్తిగా వినండి. ఫోన్‌లో ఏది సహజంగా, స్పష్టంగా అనిపించిందో ఎంచుకోండి. చివర్లో మీ ఫలితం సేవ్ చేసుకోండి.</p>
  <main><progress max="20" value="0" aria-label="పూర్తయినవి"></progress><div aria-live="polite"></div><section></section><footer></footer></main>
  <script>const id=${JSON.stringify(id)},pairs=${JSON.stringify(pairs)},votes=[];
  const progress=document.querySelector("progress"),panel=document.querySelector("section"),actions=document.querySelector("footer");
  function draw(){
    const n=votes.length;
    progress.value=n;
    document.querySelector("div").textContent=n===20?"థాంక్స్! మీ సమాధానాలు సేవ్ చేసుకోండి.":"జత "+(n+1)+" / 20";
    panel.replaceChildren();actions.replaceChildren();
    if(n===20){const a=document.createElement("a");a.textContent="ఫలితం సేవ్ చేయండి";a.download=id+".json";a.href=URL.createObjectURL(new Blob([JSON.stringify({id,votes})],{type:"application/json"}));actions.append(a);return;}
    const heard=new Set();
    pairs[n].forEach((src,i)=>{const label=document.createElement("label");label.textContent=i?"B":"A";const audio=document.createElement("audio");audio.controls=true;audio.src=src;audio.onplay=()=>panel.querySelectorAll("audio").forEach(a=>{if(a!==audio)a.pause()});audio.onended=()=>{heard.add(i);if(heard.size===2)actions.querySelectorAll("button").forEach(b=>b.disabled=false)};label.append(audio);panel.append(label)});
    Object.entries({A:"A",B:"B",both:"రెండూ బాగున్నాయి",neither:"రెండూ నచ్చలేదు"}).forEach(([v,title])=>{const b=document.createElement("button");b.disabled=true;b.textContent=title;b.onclick=()=>{votes.push(v);draw()};actions.append(b)});
  }draw()</script></html>`;
}
function score() {
  const keys:Key[]=JSON.parse(readFileSync(keyFile,"utf8"));
  if (keys.length!==3 || new Set(keys.map(k=>k.id)).size!==3) throw Error("Three independent ballots are required.");
  const counts={wording:0,pace:0,ambience:0,both:0,neither:0,reference:0};
  for(const key of keys) {
    const ballot=JSON.parse(readFileSync(join(folder,key.id+".json"),"utf8"));
    if (ballot.id!==key.id || !Array.isArray(ballot.votes) || ballot.votes.length!==20 || key.answers.length!==20) throw Error("Incomplete ballot.");
    ballot.votes.forEach((vote:Vote,i:number)=>{
      if (!["A","B","both","neither"].includes(vote)) throw Error("Invalid choice.");
      const {condition,candidate}=key.answers[i];
      if (vote===candidate) counts[condition as "wording"|"pace"|"ambience"]++;
      else if (vote==="both" || vote==="neither") counts[vote]++;
      else counts.reference++;
    });
  }
  const selected=counts.wording+counts.pace+counts.ambience;
  console.log({selected,total:60,...counts});
  if (selected<42) process.exitCode=1;
}
if (process.argv[2]==="prepare") void prepare().catch(e=>{console.error(e.message);process.exitCode=1;});
else if (process.argv[2]==="score") score();
else throw Error("Choose prepare (uses the configured speech account) or score.");
