import type { ShopProfile, ShopScenario } from "./types";

type Line={speaker:"Customer"|"Receptionist";text:string};
type Practice={transcript:Line[];nextStep:string;request?:string};

const wording={
  English:{
    greeting:(name:string)=>`Hello, I’m the AI receptionist for ${name}. How can I help?`,
    hoursQuestion:"When are you open, and where are you located?", hours:(value:string)=>`Our opening hours are ${value}.`, address:(value:string)=>`You can find us at ${value}.`,
    servicesQuestion:"What services do you offer, and what do they cost?", services:(value:string)=>`Here’s what we offer. ${value}`, prices:(value:string)=>`Here’s the price information we have. ${value}`,
    unknownQuestion:"Can you confirm the price and availability of a special item today?",
    priceConcern:{
      objection:"That’s a bit more than I wanted to spend.",
      listen:"I understand. What do you need it to cover?",
      need:"Just the basics. I can skip the extras.",
      callback:"Got it. Would you like someone from the shop to call you about the basic option?",
      consent:"Yes, please call me after five.",
      close:"After five. I’ll leave a note for the shop.",
      request:"The customer asked for a call after 5 p.m. to discuss a basic option within their budget.",
    },
    bookingQuestion:"Could I arrange a visit tomorrow afternoon?", humanQuestion:"Could I speak to someone at the shop?",
    ask:{hours:"Would you like me to ask the shop to check the missing detail?",services:"Shall I ask the shop to check that for you?",unknown:"I don’t have today’s price or stock for that item. Shall I ask the shop so someone can confirm?",booking:"Tomorrow afternoon. Shall I ask the shop if that time is free?",human:"Sure. What would you like the person at the shop to call you about?"},
    passed:"Answered using your saved shop details.", action:"The shop needs to reply. You can save an example request to practise.",
    requests:{hours:"Confirm the opening hours or address.",services:"Confirm the services or price information.",unknown:"Check the special item’s price and availability.",booking:"Confirm a visit for tomorrow afternoon.",human:"The customer asked to speak to someone at the shop."},
  },
  Hindi:{
    greeting:(name:string)=>`नमस्ते! मैं ${name} का एआई असिस्टेंट हूँ। बताइए, कैसे मदद करूँ?`,
    hoursQuestion:"दुकान कहाँ है और कितने बजे खुलती है?", hours:(value:string)=>`दुकान का टाइम है ${value}।`, address:(value:string)=>`पता है ${value}।`,
    servicesQuestion:"आपके यहाँ क्या-क्या काम होता है, और कितना खर्च आता है?", services:(value:string)=>`हमारे यहाँ ये काम होते हैं। ${value}`, prices:(value:string)=>`रेट ये हैं। ${value}`,
    unknownQuestion:"मुझे एक खास मॉडल चाहिए। आज मिल जाएगा? कितने का है?",
    priceConcern:{
      objection:"रेट थोड़ा ज़्यादा लग रहा है।",
      listen:"समझ गया। आपको इसमें सबसे ज़रूरी क्या चाहिए?",
      need:"बस बेसिक वाला चाहिए। एक्स्ट्रा कुछ नहीं।",
      callback:"ठीक है। बेसिक वाले के बारे में दुकान से कोई आपको फ़ोन करे?",
      consent:"हाँ, पाँच बजे के बाद फ़ोन कर दीजिए।",
      close:"ठीक है, पाँच बजे के बाद। मैं दुकान के लिए नोट छोड़ देता हूँ।",
      request:"ग्राहक को बजट में बेसिक विकल्प चाहिए। उन्होंने पाँच बजे के बाद फ़ोन करने को कहा है।",
    },
    bookingQuestion:"कल दोपहर आना है। समय मिल जाएगा?", humanQuestion:"दुकान पर किसी से बात हो सकती है?",
    ask:{hours:"बाकी बात दुकान से पता करवा दूँ?",services:"बाकी जानकारी दुकान से पता करवा दूँ?",unknown:"उस मॉडल का आज का रेट या स्टॉक मेरे पास नहीं है। दुकान से पता करवा दूँ?",booking:"कल दोपहर का समय खाली है या नहीं, दुकान से पूछ लूँ?",human:"ज़रूर। दुकान पर किस बारे में बात करनी है?"},
    passed:"दुकान की सहेजी हुई जानकारी से जवाब दिया गया।", action:"दुकान को जवाब देना है। अभ्यास के लिए आप इस अनुरोध को सहेज सकते हैं।",
    requests:{hours:"दुकान का समय या पता पूछकर बताएं।",services:"सेवाओं या कीमत की जानकारी की पुष्टि करें।",unknown:"खास सामान की कीमत और उपलब्धता की पुष्टि करें।",booking:"कल दोपहर दुकान आने का समय तय करें।",human:"ग्राहक दुकान में किसी से बात करना चाहते हैं।"},
  },
  Telugu:{
    greeting:(name:string)=>`హలో అండి! నేను ${name} ఏఐ అసిస్టెంట్‌ని. చెప్పండి, ఏం కావాలి?`,
    hoursQuestion:"మీ షాప్ ఎక్కడుంది? ఎన్ని గంటలకు తెరుస్తారు?", hours:(value:string)=>`మా షాప్ టైమింగ్స్ ${value}.`, address:(value:string)=>`అడ్రస్ ${value}.`,
    servicesQuestion:"మీ దగ్గర ఏం చేస్తారు? ఎంత ఖర్చవుతుంది?", services:(value:string)=>`మా దగ్గర ఇవి చేస్తాం. ${value}`, prices:(value:string)=>`రేట్లు ఇవండీ. ${value}`,
    unknownQuestion:"నాకో మోడల్ కావాలి. ఇవాళ స్టాక్ ఉందా? రేటెంత?",
    priceConcern:{
      objection:"రేటు నేను అనుకున్న దానికంటే ఎక్కువగా ఉందండి.",
      listen:"అర్థమైంది అండి. మీకు ముఖ్యంగా ఏం కావాలి?",
      need:"బేసిక్‌ది చాలు. ఎక్స్‌ట్రాలు అవసరం లేదు.",
      callback:"సరే. బేసిక్ ఆప్షన్ గురించి షాప్ నుంచి మీకు కాల్ చేయమంటారా?",
      consent:"అవునండి, సాయంత్రం ఐదు దాటాక చేయండి.",
      close:"సరే, ఐదు దాటాక. షాప్ వాళ్లకి నోట్ పెడతాను.",
      request:"కస్టమర్ బడ్జెట్‌లో బేసిక్ ఆప్షన్ అడిగారు. సాయంత్రం ఐదు దాటాక కాల్ చేయమన్నారు.",
    },
    bookingQuestion:"రేపు మధ్యాహ్నం షాప్‌కి రావచ్చా?", humanQuestion:"షాప్‌లో ఎవరితోనైనా మాట్లాడొచ్చా?",
    ask:{hours:"మిగతా విషయం షాప్‌లో అడిగి చెప్పమంటారా?",services:"మిగతా వివరాలు షాప్‌లో అడిగి చెప్పమంటారా?",unknown:"ఆ మోడల్ స్టాక్, రేటు నా దగ్గర లేవండి. షాప్‌లో అడిగి చెప్పమంటారా?",booking:"రేపు మధ్యాహ్నం టైమ్ ఉందేమో షాప్‌లో అడగమంటారా?",human:"సరేనండి. ఏ విషయం గురించి మాట్లాడాలనుకుంటున్నారు?"},
    passed:"మీరు సేవ్ చేసిన దుకాణ వివరాలతో సమాధానం ఇచ్చింది.", action:"దుకాణ సిబ్బంది స్పందించాలి. ప్రాక్టీస్ కోసం ఈ అభ్యర్థనను సేవ్ చేయవచ్చు.",
    requests:{hours:"దుకాణ సమయం లేదా చిరునామాను నిర్ధారించండి.",services:"సేవలు లేదా ధరల వివరాలను నిర్ధారించండి.",unknown:"ప్రత్యేక వస్తువు ధర, అందుబాటును నిర్ధారించండి.",booking:"రేపు మధ్యాహ్నం సందర్శన సమయాన్ని నిర్ధారించండి.",human:"కస్టమర్ దుకాణంలో ఎవరితోనైనా మాట్లాడాలనుకుంటున్నారు."},
  },
} as const;

export function buildShopPractice(shop:ShopProfile,scenario:ShopScenario):Practice {
  const copy=wording[shop.language];
  const greeting:Line={speaker:"Receptionist",text:copy.greeting(shop.name)};
  if (scenario==="price") {
    const price=copy.priceConcern;
    return {
      transcript:[
        greeting,
        {speaker:"Customer",text:price.objection},
        {speaker:"Receptionist",text:price.listen},
        {speaker:"Customer",text:price.need},
        {speaker:"Receptionist",text:price.callback},
        {speaker:"Customer",text:price.consent},
        {speaker:"Receptionist",text:price.close},
      ],
      nextStep:copy.action,
      request:price.request,
    };
  }
  const questions={hours:copy.hoursQuestion,services:copy.servicesQuestion,unknown:copy.unknownQuestion,booking:copy.bookingQuestion,human:copy.humanQuestion};
  const facts=scenario==="hours" ? [shop.hours && copy.hours(shop.hours),shop.address && copy.address(shop.address)] :
    scenario==="services" ? [shop.services && copy.services(shop.services),shop.priceNotes && copy.prices(shop.priceNotes)] : [];
  const needsReply=facts.length===0 || facts.some(fact=>!fact);
  const answer=[...facts,...(needsReply ? [copy.ask[scenario]] : [])].filter(Boolean).join(" ");
  return {
    transcript:[greeting,{speaker:"Customer",text:questions[scenario]},{speaker:"Receptionist",text:answer}],
    nextStep:needsReply ? copy.action : copy.passed,
    request:needsReply ? copy.requests[scenario] : undefined,
  };
}
