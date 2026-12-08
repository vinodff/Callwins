import assert from "node:assert/strict";
import test from "node:test";
import { extractWebsiteFacts, websiteRelevantLinks } from "../lib/website-facts";

const site="https://repair.example/";
const page=(html:string,url=site)=>({url,html});
const json=(value:unknown)=>`<script type="application/ld+json">${JSON.stringify(value)}</script>`;

test("reads linked structured business facts and leaves text without a published price unused",()=>{
  const facts=extractWebsiteFacts([page(json({"@graph":[
    {"@type":"AutoRepair",name:"Ravi Repairs",address:{"@type":"PostalAddress",streetAddress:"12 Lake Road",addressLocality:"Hyderabad",postalCode:"500001"},
      openingHoursSpecification:{"@type":"OpeningHoursSpecification",dayOfWeek:["https://schema.org/Monday","https://schema.org/Tuesday"],opens:"09:30",closes:"18:00"},
      priceRange:"₹₹",hasOfferCatalog:{"@type":"OfferCatalog",itemListElement:[{"@id":"#inspection"},{"@id":"#battery"}]}},
    {"@id":"#inspection","@type":"Offer",price:499,priceCurrency:"INR",itemOffered:{"@type":"Service",name:"On-site inspection"}},
    {"@id":"#battery","@type":"Offer",itemOffered:{"@type":"Service",name:"Battery service"}},
    {"@type":"Offer",name:"Unrelated product",price:100,priceCurrency:"USD"},
  ]}))]);
  assert.deepEqual(facts,{
    name:{value:"Ravi Repairs",source:site},
    hours:{value:"Monday, Tuesday: 09:30 to 18:00",source:site},
    address:{value:"12 Lake Road, Hyderabad, 500001",source:site},
    services:{value:"On-site inspection. Battery service",source:site},
    priceNotes:{value:"On-site inspection INR 499",source:site},
  });
  assert.deepEqual(extractWebsiteFacts([page(json({"@type":"Store",name:"Shop",priceRange:"$$"}))]).priceNotes,undefined);
});

test("collects owner software description and exact FAQ pricing, then offers contact evidence",()=>{
  const home=page(json([
    {"@type":"Organization","@id":site+"#business",name:"Repair Desk"},
    {"@type":"SoftwareApplication",name:"Other app",url:"https://another.example/",publisher:{"@id":site+"#business"},description:"Unrelated foreign product"},
    {"@type":"SoftwareApplication",name:"Repair Desk",url:site,publisher:{"@id":site+"#business"},description:"Repair booking and job status for customer devices.",
      offers:{"@type":"AggregateOffer",priceCurrency:"INR",lowPrice:0,highPrice:999}},
    {"@type":"FAQPage",mainEntity:[{"@type":"Question",name:"How much does it cost?",acceptedAnswer:{"@type":"Answer",text:"A confirmed home visit costs ₹599."}}]},
  ])+`<nav><a href="/features">Features</a><a href="/plans">Plans</a><a href="/contact#office">Contact us</a><a href="https://another.example/pricing">External prices</a></nav>`);
  const links=websiteRelevantLinks(home);
  assert.deepEqual(links,["https://repair.example/plans","https://repair.example/contact"]);
  const result=extractWebsiteFacts([home,page("<h2>Phone support.</h2><p>Monday to Friday, 9:00 AM to 6:00 PM IST</p><h2>Operating office.</h2><p>44 Park Avenue, Hyderabad 500002</p>",links[1])]);
  assert.deepEqual(result.services,{value:"Repair booking and job status for customer devices.",source:site});
  assert.deepEqual(result.priceNotes,{value:"A confirmed home visit costs ₹599.",source:site});
  assert.deepEqual(result.hours,{value:"Monday to Friday, 9:00 AM to 6:00 PM IST",source:links[1]});
  assert.deepEqual(result.address,{value:"44 Park Avenue, Hyderabad 500002",source:links[1]});
});

test("drafts from conventional services and pricing sections while ignoring hidden and obsolete copy",()=>{
  const home=page(`<title>Ravi &amp; Co. | Repairs</title><h1>Ravi &amp; Co.</h1>
    <script>const x = "<h2>Services</h2><p>Fake</p>";</script>
    <div hidden><h2>Address</h2><p>999 Fake Street, Fake</p></div>
    <h2>Services</h2><ul><li>Screen repairs</li><li>Battery replacements</li></ul>
    <h2>Pricing</h2><h3>Inspection</h3><p><del>₹799</del> ₹499</p>
    <p style="display:none;">Removal charge ₹1000</p>
    <h2>Contact</h2><p>Give us a call.</p>`);
  assert.deepEqual(extractWebsiteFacts([home]),{
    name:{value:"Ravi & Co.",source:site},
    services:{value:"Screen repairs. Battery replacements",source:site},
    priceNotes:{value:"Inspection: ₹499",source:site},
  });
  const unlisted=page('<title>Big Marketing Slogan</title><h1>Click here today!</h1><p>Approval needed, terms may apply.</p>');
  assert.deepEqual(extractWebsiteFacts([unlisted]),{});
});

test("can read the selected plan price from a pricing route with visually crossed-off former prices",()=>{
  const plans=page('<h1>Pay once.</h1><h3>Basic</h3><p><span class="line-through">₹799</span> ₹499</p>','https://repair.example/plans');
  assert.deepEqual(extractWebsiteFacts([plans]).priceNotes,{value:"Basic: ₹499",source:plans.url});
});
