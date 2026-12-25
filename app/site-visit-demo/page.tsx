import type { Metadata } from "next";
import { PropertyDemo } from "../../components/public/PropertyDemo";
import { SiteFooter, SiteHeader } from "../../components/public/SiteChrome";
import styles from "../../components/public/PropertyDemo.module.css";

export const metadata: Metadata = {
  alternates:{canonical:"/site-visit-demo"},
  title: "Try a property call",
  description: "Explore how a CallWins property agent handles a site visit, a callback, or a question it needs to verify.",
};

export default function SiteVisitDemoPage() {
  return <div className="bd-public">
    <SiteHeader/>
    <main id="main-content" className={styles.page} tabIndex={-1}>
      <div className="bd-container">
        <header className={styles.intro}>
          <h1>Try a property call.</h1>
          <p>See how a Telugu voice agent follows up on a project enquiry and gives your sales team a clear next step.</p>
          <p className={styles.demoNote}>This example uses fictional details. No phone rings and no visit is booked.</p>
        </header>
        <PropertyDemo/>
      </div>
    </main>
    <SiteFooter/>
  </div>;
}
