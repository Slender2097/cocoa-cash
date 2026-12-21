// src/pages/privacy.tsx

// Fill these in before this page goes live. They are shown on the page as written.
const OPERATOR = "[legal name of entity]";
const ADDRESS = "[address]";
const CONTACT = "[privacy@cocoa.cash]";

export default function Privacy() {
  return (
    <div className="min-h-screen bg-[#14251f] text-[#e8fff7] py-12 px-6">
      <div className="max-w-4xl mx-auto">
        <h1 className="text-4xl font-bold mb-2">Privacy Policy</h1>
        <p className="text-[#4ff4c6] mb-10">Last Updated: December 21, 2026</p>

        <div className="prose prose-invert max-w-none text-[#e8fff7]/90 leading-relaxed text-sm space-y-8">
          <p>Cocoa Cash is a non-custodial wallet that runs in your browser. Your recovery phrase, ecash, and wallet history stay on your device and are never sent to us. This policy covers the small amount of data processed when your browser loads the site.</p>

          <h2 className="text-xl text-[#4ff4c6]">Who We Are</h2>
          <p>Cocoa Cash is operated by {OPERATOR}, {ADDRESS}, Costa Rica. Contact: {CONTACT}</p>

          <h2 className="text-xl text-[#4ff4c6]">What Stays on Your Device</h2>
          <p>Your recovery phrase, ecash, mint list, and history are stored in your browser’s localStorage on your device. They are never sent to us, and we have no copy of them. The QR scanner uses your camera only on your device; images are not uploaded or stored. Because we have no copy, clearing site data or losing your device deletes the wallet. The 12-word phrase restores sats you receive after the November 2026 update. Sats you already held still need a token backup from the Seed vault.</p>

          <h2 className="text-xl text-[#4ff4c6]">What We Process</h2>
          <p>When your browser loads the site, our hosting provider, Vercel, receives the technical data any website receives: your IP address, browser and device type, the page requested, and the time. This data is used only to deliver the site and protect it against abuse and attacks.</p>

          <h2 className="text-xl text-[#4ff4c6]">What We Do Not Do</h2>
          <ul className="list-disc pl-6 space-y-2">
            <li>No accounts, and no email or other personal details required</li>
            <li>No analytics, advertising tools, or third-party scripts</li>
            <li>No tracking cookies</li>
            <li>No tracking of your transactions or mint usage</li>
            <li>No profiles, and no selling or sharing of personal data</li>
          </ul>

          <h2 className="text-xl text-[#4ff4c6]">Legal Basis</h2>
          <p>We process request data on the basis of our legitimate interest in delivering a working and secure website (GDPR art. 6(1)(f)).</p>

          <h2 className="text-xl text-[#4ff4c6]">Retention</h2>
          <p>Request logs are kept only for Vercel’s log retention period.</p>

          <h2 className="text-xl text-[#4ff4c6]">Recipients and Transfers</h2>
          <p>Vercel Inc. hosts the site and processes request data on our behalf as our processor. Vercel is based in the United States. Transfers rely on Vercel’s participation in the EU-U.S. Data Privacy Framework (and its UK and Swiss counterparts) and, where required, Standard Contractual Clauses.</p>

          <h2 className="text-xl text-[#4ff4c6]">Mints and Lightning</h2>
          <p>When you use a mint, your browser connects to it directly. The mint, and any Lightning node involved, can see your IP address, the amounts, and the invoices you use, under its own privacy terms. We do not receive this information.</p>

          <h2 className="text-xl text-[#4ff4c6]">Your Rights</h2>
          <p>Depending on where you live, you may have the right to access, correct, delete, restrict, or object to the processing of your personal data, and to complain to a data protection authority, such as your local authority in the EU or UK, or PRODHAB in Costa Rica. We have no accounts, so we usually cannot link a request to a specific person’s data, but contact us and we will help.</p>

          <h2 className="text-xl text-[#4ff4c6]">Children</h2>
          <p>The site is not intended for anyone under 18.</p>

          <h2 className="text-xl text-[#4ff4c6]">Changes</h2>
          <p>We will post any changes on this page with a new date.</p>

          <p className="text-xs text-[#e8fff7]/50 mt-12">
            Questions or concerns? Contact us at <a href={`mailto:${CONTACT}`} className="text-[#4ff4c6] underline">{CONTACT}</a>
          </p>

          <p className="text-xs text-[#e8fff7]/50">Cocoa Cash • Global</p>
        </div>
      </div>
    </div>
  );
}
