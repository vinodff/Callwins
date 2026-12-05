import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Intro } from "./Elements";
import { PricingCalculator } from "./PricingCalculator";
const plans = [
  ["Standard","5","An everyday voice for follow-ups and reception.","/signup"],
  ["Premium","6.80","A higher voice tier for your cost estimates.","/signup"],
  ["Volume","3.50","An illustrative starting rate for larger teams.","/contact"],
];
const questions = [
  ["What is a channel?","A channel handles one concurrent call. The estimator includes one number with its first channel at ₹649 per month and ₹649 for each additional channel."],
  ["How are connected minutes calculated?","Multiply the number of answered calls by the average time spent speaking on each call."],
  ["Will I be charged for testing?","Simulations run without a payment method. The calculator displays illustrative costs in rupees before GST."],
];
export function PricingPage() {
  return <><Intro tag="Cost calculator" title="Estimate your calling budget." description="These are example rates for planning. Real call charges depend on your carrier and speech providers. Practice calls are free."/><div className="mk-plans">{plans.map(([name,price,desc,href])=><div key={name}><small>{name} example</small><h2>₹{price} <span>/ min</span></h2><p>{desc}</p><Link className="mk-link" href={href}>{name === "Volume" ? "Ask about a live pilot" : "Try a practice call"}<ArrowRight size={15}/></Link></div>)}</div><PricingCalculator/><div className="mk-faq"><h2>Cost questions</h2>{questions.map(([q,a])=><details key={q}><summary>{q}</summary><p>{a}</p></details>)}</div></>;
}
