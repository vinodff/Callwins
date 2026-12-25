import assert from "node:assert/strict";
import { test } from "node:test";
import { readCallLanguageRequest } from "../lib-live/conversation-style";
import { callWasRefused, type Row } from "../lib-live/gateway-protocol";
import { directProductReply } from "../lib-live/product-dialogue";

test("standalone requests survive ASR repeats, postpositions, code-switching and polite fillers",()=>{
  for (const text of [
    "తెలుగు తెలుగు.", "తెలుగు, తెలుగు!", "తెలుగు... Telugu.", "హలో అండి, తెలుగు తెలుగు.", "తెలుగులోనే.",
    "తెలుగులో మాట్లాడండి", "తెలుగు లో మాట్లాడండి ప్లీజ్", "మీరు తెలుగులో మాట్లాడగలరా?",
    "Can we speak Telugu?", "తెలుగు లో మాట్లాడవా?", "మీరు తెలుగులోనే మాటాడండి",
    "తెలుగులో చెప్పండి అండి.", "తెలుగులో చెప్పగలరా?", "నాకు తెలుగు మాత్రమే వచ్చు.", "మీకు తెలుగు వచ్చా?",
    "తెలుగు ప్లీజ్ తెలుగు", "నాకు తెలుగే వచ్చు", "ఒక్కసారి తెలుగులో చెప్పండి", "మాట్లాడండి తెలుగులో",
    "తెలుగులో మాత్రమే మాట్లాడండి", "నాకు ఇంగ్లీష్ అర్థం కాదు, తెలుగులో మాట్లాడండి.",
    "I don't understand English. Can you speak Telugu?", "No, Telugu please.",
    "telugu lo matladandi", "telugulo cheppandi", "Please speak in Telugu.", "Can you talk in Telugu?",
    "తెలుగు లో speak చేయండి", "Please switch to Telugu", "Telugu mein bolo", "तेलुगु में बोलिए",
    "मुझे हिंदी नहीं आती है, मुझे केवल तेलुगु आती है।",
  ]) assert.deepEqual(readCallLanguageRequest(text),{language:"Telugu",continuation:""},text);
  for (const text of ["హిందీలో మాట్లాడండి.", "Hindi, hindi please", "हिन्दी में बात करें", "Hindi lo cheppandi"]) {
    assert.deepEqual(readCallLanguageRequest(text),{language:"Hindi",continuation:""},text);
  }
  for (const text of ["Can you speak English?", "ఇంగ్లీష్‌లో మాట్లాడండి", "I know only English", "अंग्रेज़ी में बात कीजिए"]) {
    assert.deepEqual(readCallLanguageRequest(text),{language:"English",continuation:""},text);
  }
});

test("the caller's actual question keeps its spelling and punctuation on either side of the directive",()=>{
  for (const [text,continuation] of [
    ["తెలుగులో మాట్లాడండి, ధర ఎంత?", "ధర ఎంత?"],
    ["మీ పేరేంటి? తెలుగులో చెప్పండి.", "మీ పేరేంటి?"],
    ["మీ పేరేంటి తెలుగులో చెప్పండి.", "మీ పేరేంటి"],
    ["Telugu please. What's your name?", "What's your name?"],
    ["మీ పేరు తెలుగులో చెప్పండి.", "మీ పేరు"],
    ["Please speak Telugu. How much is the 60-minute plan?", "How much is the 60-minute plan?"],
    ["తెలుగులో చెప్పండి మీ పేరేంటి?", "మీ పేరేంటి?"],
    ["telugu lo cheppandi, Windows 11 కి?", "Windows 11 కి?"],
    ["తెలుగు తెలుగు, మీ పేరు ఏంటి?", "మీ పేరు ఏంటి?"],
    ["తెలుగు తెలుగు మీ పేరేంటి?", "మీ పేరేంటి?"],
    ["తెలుగులో మీ పేరేంటి?", "మీ పేరేంటి?"],
    ["English వద్దు, తెలుగులో మాట్లాడండి. ఫ్రీ ఉందా?", "ఫ్రీ ఉందా?"],
  ]) assert.deepEqual(readCallLanguageRequest(text),{language:"Telugu",continuation},text);
  assert.deepEqual(readCallLanguageRequest("हिंदी में बात करें। इसके दाम क्या हैं?"),{language:"Hindi",continuation:"इसके दाम क्या हैं?"});
});

test("a refusal combined with a language directive stays refused on reconnect",()=>{
  const text="తెలుగులో మాట్లాడండి, మళ్లీ కాల్ చేయకండి";
  const job:Row={id:"local",input:JSON.stringify({language:"Telugu"}),fingerprint:"",status:"connected",duration:0,
    transcript:JSON.stringify([{speaker:"Contact",text}]),summary:"",created:0,connected:0,carrier:null};
  assert.equal(callWasRefused(job),true);
  const product={name:"Demo",language:"Telugu" as const,answers:{overview:"Explain"}};
  assert.equal(directProductReply("Telugu",product,[{role:"user",content:text}]),"సరేనండి, థాంక్స్.");
});

test("incidental mentions, ambiguity, unsupported languages and negative requests never switch language",()=>{
  for (const text of [
    "I don't speak Telugu.", "Please don't speak in Telugu.", "Not Telugu.", "No English please.",
    "తెలుగులో మాట్లాడకండి", "నాకు తెలుగు రాదు", "హిందీ మాట్లాడొద్దండి.", "తెలుగులో మాట్లాడండి అని చెప్పలేదు",
    "Can I speak English?", "Does it support Telugu?", "Is it available in Telugu?",
    "తెలుగులో సపోర్ట్ ఉందా?", "తెలుగు తెలుగు సినిమా", "తెలుగులో మాట్లాడితే అర్థం అవుతుందా?",
    "Telugu or English?", "Telugu Hindi", "English plan price?", "Hindi interview questions", "Can you speak Telugu or Hindi?",
    "Can you speak English in this app?", "I know only Telugu movies", "Do you know Hindi?", "Does the website speak Hindi?",
    "आप हिंदी में बात मत कीजिए", "మాట్లాడండి.", "Kannada", "",
  ]) assert.equal(readCallLanguageRequest(text),undefined,text);
});
