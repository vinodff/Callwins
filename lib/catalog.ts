export const flows = {
  "instant-leads": {
    title: "Instant leads", headline: "Turn a new enquiry into a conversation.",
    description: "Give your agent a new lead, run a test call and see the next step alongside the original enquiry.",
    brief: "Introduce yourself as the team’s AI assistant and mention the website enquiry. Ask what the customer is looking for. If they’d like a callback, ask what time works.",
    steps: [
      ["Capture the enquiry", "Add a contact or submit their name and number through your workspace’s lead intake endpoint."],
      ["Start the conversation", "Choose an agent and run an outbound simulation using the contact’s details."],
      ["Review the result", "Open Conversations to read the transcript, check the outcome and export the details."],
    ],
  },
  campaigns: {
    title: "Bulk campaigns", headline: "Give every name on your list a next step.",
    description: "Bring your contacts together in one campaign. Work through a test batch, pause between runs and see each result in context.",
    brief: "Briefly identify yourself as the team’s AI assistant and mention the original enquiry. Ask if the customer still needs help. Follow their lead and thank them if they decline.",
    steps: [
      ["Bring your list", "Upload a CSV containing a name and phone column. Review the import before running your campaign."],
      ["Work through a batch", "Assign a voice agent and start a simulation. Pause and resume the campaign as you review progress."],
      ["Take the results with you", "Review individual conversations and download results for your team."],
    ],
  },
  inbound: {
    title: "Inbound reception", headline: "Make the first hello count.",
    description: "Give callers a clear greeting and a helpful next step. Rehearse reception calls in your workspace before connecting a carrier.",
    brief: "Welcome the caller as the business’s AI assistant. Answer their question in everyday language. If a teammate needs to check something, ask whether they’d like a callback.",
    steps: [
      ["Set the greeting", "Write a short brief with your business name, opening hours and the questions your receptionist should ask."],
      ["Rehearse an inbound call", "Choose an agent and select an incoming test call in the workspace."],
      ["Read the handover", "Open the call record to see who called, the conversation and its outcome."],
    ],
  },
} as const;

export const languages = [
  ["Hindi", "हिन्दी", "नमस्ते! मैं एआई असिस्टेंट हूँ। आपने जो पूछा था, उसी बारे में फ़ोन है। एक मिनट बात हो सकती है?"],
  ["English", "English", "Hello! You asked about our services. Is this a good time for a quick call?"],
  ["Telugu", "తెలుగు", "హలో అండి! నేను ఏఐ అసిస్టెంట్‌ని. మీరు అడిగిన విషయం గురించి కాల్ చేశాను. ఒక్క నిమిషం మాట్లాడొచ్చా?"],
  ["Tamil", "தமிழ்", "வணக்கம்! எங்கள் சேவை பற்றி கேட்டிருந்தீர்கள். இப்போது பேசலாமா?"],
  ["Kannada", "ಕನ್ನಡ", "ನಮಸ್ಕಾರ! ನಮ್ಮ ಸೇವೆಯ ಬಗ್ಗೆ ನೀವು ವಿಚಾರಿಸಿದ್ದೀರಿ. ಈಗ ಮಾತನಾಡಬಹುದೇ?"],
  ["Malayalam", "മലയാളം", "നമസ്കാരം! ഞങ്ങളുടെ സേവനത്തെക്കുറിച്ച് നിങ്ങൾ ചോദിച്ചിരുന്നു. ഇപ്പോൾ സംസാരിക്കാമോ?"],
  ["Marathi", "मराठी", "नमस्कार! तुम्ही आमच्या सेवेबद्दल चौकशी केली होती. आता बोलायला वेळ आहे का?"],
] as const;

export const industries = [
  ["real-estate", "Real estate", "Find the right time for a viewing", "Ask about the area, property type and budget. Offer to record a preferred viewing time."],
  ["education", "Education & coaching", "Follow up on course enquiries", "Find out which course the learner wants, their preferred batch and a time for an admissions callback."],
  ["healthcare", "Clinics & hospitals", "Keep reception moving", "Confirm the requested department and appointment time. Refer medical questions to the clinic team."],
  ["automotive", "Automotive", "Turn enquiries into test drives", "Ask which model the customer wants to see and collect their preferred dealership and test-drive time."],
  ["ecommerce", "E-commerce", "Confirm delivery details", "Confirm the order reference, delivery window and whether the customer wants a callback about their order."],
  ["bfsi", "Financial services", "Handle routine account follow-ups", "Ask if the account holder wants a callback from the service team about a renewal. Do not ask for account credentials."],
  ["recruitment", "Recruitment", "Screen initial applications", "Ask candidates about their availability, role preference and a suitable time for an interview."],
  ["restaurants", "Restaurants", "Take the reservation details", "Ask for the party size, date and preferred seating time, then read the reservation request back."],
  ["banking", "Banking & lending", "Route enquiry callbacks", "Collect the requested service and branch, and ask when a staff member may return the call."],
  ["insurance", "Insurance", "Arrange renewal callbacks", "Ask policyholders whether they want to speak to their advisor before their renewal date."],
  ["solar", "Solar installers", "Coordinate site assessments", "Ask about the site type and service area. Record convenient times for an assessment."],
  ["home-services", "Home services", "Schedule service visits", "Ask what needs attention and collect a preferred service window and neighbourhood."],
  ["diagnostics", "Diagnostic labs", "Confirm collection slots", "Confirm the requested pickup window and refer preparation questions to the lab team."],
  ["fitness", "Gyms & fitness", "Arrange a first session", "Ask about class interests and availability for a trial session."],
  ["saas", "B2B software", "Qualify demo requests", "Ask about the team’s use case, team size and preferred demonstration time."],
  ["telecom", "Broadband providers", "Schedule installations", "Confirm the service area and preferred installation window."],
  ["retail", "Retail", "Follow up on store enquiries", "Ask about the product of interest and arrange a store callback."],
  ["jewellery", "Jewellery", "Arrange showroom visits", "Ask which collection interests the caller and record their preferred visit time."],
  ["salons", "Salons & spas", "Handle booking enquiries", "Collect the service, preferred stylist and appointment window."],
  ["travel", "Hotels & travel", "Collect booking preferences", "Ask about travel dates, party size and room preferences, then arrange a callback."],
  ["logistics", "Logistics", "Confirm pickup windows", "Ask about the pickup area, shipment reference and available collection window."],
] as const;

export const guides = [
  {slug:"first-agent", name:"Write your first agent brief", category:"Getting started", intro:"Give your agent one clear job and a finish line.", steps:[
    ["Begin with the caller", "Say who is calling, the business they represent and why this contact is hearing from you."],
    ["Pick two questions", "For a viewing request, the area and a suitable visit time may be enough. Keep the conversation short."],
    ["Define the handover", "State what a useful call record should include. Run a test and check the saved conversation before adding more instructions."],
  ]},
  {slug:"prepare-a-csv", name:"Prepare a campaign CSV", category:"Campaigns", intro:"A clean contact list makes a campaign easier to review.", steps:[
    ["Set up the columns", "Put name and phone in the header row. Keep a single contact on each following row."],
    ["Check phone numbers", "Use a country code for international numbers. Remove blank rows, incomplete numbers and duplicate entries."],
    ["Try a small batch", "Import a few example contacts, run a simulated campaign and inspect the exported conversations."],
  ]},
  {slug:"review-conversations", name:"Read your call outcomes", category:"Conversations", intro:"Use the call record to decide what your team should do next.", steps:[
    ["Find the conversation", "Open the conversation list and search for the contact or filter the outcome."],
    ["Read the context", "Review the summary alongside the transcript. A callback request should have a clear next step."],
    ["Export for follow-up", "Download conversation results when another team needs the records. Simulator transcripts describe example conversations."],
  ]},
] as const;
