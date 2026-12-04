import Link from "next/link";
import { BrandMark } from "../public/SiteChrome";

export function Brand() {
  return <Link className="bd-brand" href="/" aria-label="CallsWins home"><BrandMark/></Link>;
}
