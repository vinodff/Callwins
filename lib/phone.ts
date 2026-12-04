export function canonicalPhone(value:string) {
  let phone=value.replace(/[\s().-]/g,"");
  if (/^00\d{8,15}$/.test(phone)) phone="+"+phone.slice(2);
  else if (/^91\d{10}$/.test(phone)) phone="+"+phone;
  else if (/^0?\d{10}$/.test(phone)) phone="+91"+phone.slice(-10);
  return /^\+[1-9]\d{7,14}$/.test(phone) ? phone : null;
}
