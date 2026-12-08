import type { ShopProfile, ShopScenario } from "./types";

type Line={speaker:"Customer"|"Receptionist";text:string};
type Practice={transcript:Line[];nextStep:string;request?:string};

const wording={
  English:{
    greeting:(name:string)=>`Hello, I’m the AI receptionist for ${name}. How can I help?`,
    hoursQuestion:"When are you open, and where are you located?", hours:(value:string)=>`Our opening hours are ${value}.`, address:(value:string)=>`You can find us at ${value}.`,
    servicesQuestion:"What services do you offer, and what do they cost?", services:(value:string)=>`Here’s what we offer. ${value}`, prices:(value:string)=>`Here’s the price information we have. ${value}`,
    unknownQuestion:"Can you confirm the price and availability of a special item today?",
    bookingQuestion:"Could I arrange a visit tomorrow afternoon?", humanQuestion:"Could I speak to someone at the shop?",
    confirm:"I can pass your question and preferred time to the shop so someone can confirm.",
    passed:"Answered using your saved shop details.", action:"The shop needs to reply. You can save an example request to practise.",
    requests:{hours:"Confirm the opening hours or address.",services:"Confirm the services or price information.",unknown:"Check the special item’s price and availability.",booking:"Confirm a visit for tomorrow afternoon.",human:"The customer asked to speak to someone at the shop."},
  },
  Hindi:{
    greeting:(name:string)=>`नमस्ते, मैं ${name} का एआई सहायक हूँ। मैं आपकी क्या मदद कर सकता हूँ?`,
    hoursQuestion:"दुकान कब खुलती है और कहाँ है?", hours:(value:string)=>`दुकान खुलने का समय है ${value}।`, address:(value:string)=>`दुकान का पता है ${value}।`,
    servicesQuestion:"आप कौन-सी सेवाएँ देते हैं और उनकी कीमत क्या है?", services:(value:string)=>`हम ये सेवाएँ देते हैं। ${value}`, prices:(value:string)=>`हमारे पास कीमत की यह जानकारी है। ${value}`,
    unknownQuestion:"क्या आप आज किसी खास सामान की कीमत और उपलब्धता बता सकते हैं?",
    bookingQuestion:"क्या मैं कल दोपहर दुकान आ सकता हूँ?", humanQuestion:"क्या मैं दुकान में किसी से बात कर सकता हूँ?",
    confirm:"मैं आपका सवाल और आपके लिए सही समय दुकान तक पहुँचा सकता हूँ, ताकि कोई आपको पक्की जानकारी दे सके।",
    passed:"दुकान की सहेजी हुई जानकारी से जवाब दिया गया।", action:"दुकान को जवाब देना है। अभ्यास के लिए आप इस अनुरोध को सहेज सकते हैं।",
    requests:{hours:"दुकान का समय या पता पूछकर बताएं।",services:"सेवाओं या कीमत की जानकारी की पुष्टि करें।",unknown:"खास सामान की कीमत और उपलब्धता की पुष्टि करें।",booking:"कल दोपहर दुकान आने का समय तय करें।",human:"ग्राहक दुकान में किसी से बात करना चाहते हैं।"},
  },
  Telugu:{
    greeting:(name:string)=>`నమస్కారం, నేను ${name} తరఫున మాట్లాడే ఏఐ సహాయకుడిని. మీకు ఎలా సహాయం చేయగలను?`,
    hoursQuestion:"దుకాణం ఎప్పుడు తెరిచి ఉంటుంది? దుకాణం ఎక్కడ ఉంది?", hours:(value:string)=>`దుకాణం తెరిచి ఉండే సమయాలు ${value}.`, address:(value:string)=>`దుకాణం చిరునామా ${value}.`,
    servicesQuestion:"మీరు ఏ సేవలు అందిస్తారు? వాటి ధర ఎంత?", services:(value:string)=>`మేము ఈ సేవలు అందిస్తాము. ${value}`, prices:(value:string)=>`మా దగ్గర ఉన్న ధరల సమాచారం ఇది. ${value}`,
    unknownQuestion:"ఒక ప్రత్యేక వస్తువు ఈరోజు ఉందో లేదో, దాని ధర ఎంతో చెబుతారా?",
    bookingQuestion:"నేను రేపు మధ్యాహ్నం దుకాణానికి రావచ్చా?", humanQuestion:"దుకాణంలో ఎవరితోనైనా మాట్లాడవచ్చా?",
    confirm:"మీ ప్రశ్నను, మీకు అనుకూలమైన సమయాన్ని దుకాణ సిబ్బందికి తెలియజేయగలను. వారు వివరాలు నిర్ధారిస్తారు.",
    passed:"మీరు సేవ్ చేసిన దుకాణ వివరాలతో సమాధానం ఇచ్చింది.", action:"దుకాణ సిబ్బంది స్పందించాలి. ప్రాక్టీస్ కోసం ఈ అభ్యర్థనను సేవ్ చేయవచ్చు.",
    requests:{hours:"దుకాణ సమయం లేదా చిరునామాను నిర్ధారించండి.",services:"సేవలు లేదా ధరల వివరాలను నిర్ధారించండి.",unknown:"ప్రత్యేక వస్తువు ధర, అందుబాటును నిర్ధారించండి.",booking:"రేపు మధ్యాహ్నం సందర్శన సమయాన్ని నిర్ధారించండి.",human:"కస్టమర్ దుకాణంలో ఎవరితోనైనా మాట్లాడాలనుకుంటున్నారు."},
  },
} as const;

export function buildShopPractice(shop:ShopProfile,scenario:ShopScenario):Practice {
  const copy=wording[shop.language];
  const questions={hours:copy.hoursQuestion,services:copy.servicesQuestion,unknown:copy.unknownQuestion,booking:copy.bookingQuestion,human:copy.humanQuestion};
  const facts=scenario==="hours" ? [shop.hours && copy.hours(shop.hours),shop.address && copy.address(shop.address)] :
    scenario==="services" ? [shop.services && copy.services(shop.services),shop.priceNotes && copy.prices(shop.priceNotes)] : [];
  const needsReply=facts.length===0 || facts.some(fact=>!fact);
  const answer=[...facts,...(needsReply ? [copy.confirm] : [])].filter(Boolean).join(" ");
  return {
    transcript:[{speaker:"Receptionist",text:copy.greeting(shop.name)},{speaker:"Customer",text:questions[scenario]},{speaker:"Receptionist",text:answer}],
    nextStep:needsReply ? copy.action : copy.passed,
    request:needsReply ? copy.requests[scenario] : undefined,
  };
}
