// Unlabelled numbers can be prices. Allow explicit units and OS versions.
export function possibleAmount(value:string) {
  const text=value.normalize("NFKC").replace(/\p{Cf}/gu,"")
    .replace(/\b(?:windows|macos|version|android|ios)\s+\d+(?:\.\d+)*\b/giu,"")
    .replace(/\p{N}+\s*(?:(?:minutes?|mins?|hours?|seconds?|mb|gb|bit|days?)\b|మినిట్స్|నిమిషా|గంటల|मिनट)/giu,"");
  return /\p{N}|\p{Sc}|\b(?:rupees?|dollars?|inr|usd|eur)\b|రూపాయ|रुपये/iu.test(text);
}

export function claimsAction(value:string) {
  const text=value.normalize("NFKC").replace(/\p{Cf}/gu,"");
  return /\b(?:sent|delivered|scheduled|booked|rescheduled|transferred|connected you|refunded|confirmed your|approved your|will (?:call|send|transfer)|whats\s*app)\b|వాట్సా|పంపించా|పంపాను|పంపేశ|పంపించేశ|పంపుతా|కలిపా|బుక్ చేశ|రిఫండ్ చేశ|भेज दिया|भेजा|बुक कर|जोड़ दिया|कॉल करेंगे/iu.test(text);
}
