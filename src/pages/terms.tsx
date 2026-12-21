// src/pages/terms.tsx
import Link from "next/link";

export default function Terms() {
  return (
    <div className="min-h-screen bg-[#14251f] text-[#e8fff7] py-12 px-6">
      <div className="max-w-4xl mx-auto">
        <h1 className="text-4xl font-bold mb-2">Terms of Service</h1>
        <p className="text-[#4ff4c6] mb-10">Last Updated: December 21, 2026</p>

        <div className="prose prose-invert max-w-none text-[#e8fff7]/90 leading-relaxed text-sm space-y-8">
          <p><strong>IMPORTANT NOTICE:</strong> THESE TERMS OF SERVICE INCLUDE A MEDIATION-FIRST CLAUSE REQUIRING MEDIATION BEFORE ARBITRATION OR LITIGATION. PLEASE READ THESE TERMS CAREFULLY. IF YOU DO NOT AGREE, DO NOT USE COCOA CASH.</p>

          <p>ALL REFERENCES TO LAW, REGULATION, AND JURISDICTION IN THESE TERMS REFER TO THE LAWS AND REGULATIONS OF THE USER’S JURISDICTION. USERS ARE RESPONSIBLE FOR DETERMINING THE LEGALITY AND REGULATORY COMPLIANCE OF THEIR ACTIVITIES.</p>

          <p>COCOA CASH DOES NOT HOLD, SEND, OR RECEIVE ECASH FOR YOU, CANNOT SEE OR MONITOR YOUR TRANSACTIONS, AND DOES NOT OPERATE OR VERIFY ANY MINTS.</p>

          <p>These Terms of Service (these “Terms”) constitute the entire agreement and understanding between you (“you” or “your”) and the operators of cocoa.cash (“Cocoa Cash,” “we,” “us,” or “our”) regarding your use of the Cocoa Cash website and any related applications, software, code, or services (collectively, the “Site” or “Services”). By accessing or using the Site or Services, you acknowledge that you have read, understand, and agree to be bound by these Terms. If you do not agree, do not access or use the Site or Services.</p>

          <h2 className="text-xl text-[#4ff4c6]">1. Nature of the Services</h2>
          <p>1.1 Software That Runs on Your Device: The Site delivers client-side software (the “wallet”) that implements the open-source Cashu protocol to your browser, where it runs on your device. The wallet stores your recovery phrase, ecash, and history in your browser’s storage on your device, and sends the requests you start (such as mint, melt, swap, and token-check requests) directly from your device to the Mint you choose. We do not currently implement Nostr Wallet Connect (NWC) or LNURL.</p>
          <p>1.2 No Custody, No Transmission: Cocoa Cash does not receive, hold, transmit, exchange, issue, or redeem ecash, bitcoin, or any other value, for you or for anyone else. We do not operate any Mint, Lightning node, or server that processes your wallet activity. We have no access to your recovery phrase or ecash and cannot move, freeze, reverse, or recover them. We charge no fees.</p>
          <p>1.3 Code We Publish: Apart from the static web host (Vercel) that delivers the code to your browser, we run no servers. We decide which version of the code is published at https://cocoa.cash, and your browser runs the version deployed when you load the Site. The source code is public, so you or anyone else can review it or run it independently.</p>
          <p>1.4 Not a Financial Institution: Cocoa Cash is not a bank, money transmitter, payment service provider, e-money issuer, crypto-asset or virtual asset service provider, exchange, custodian, or financial adviser, holds no license or registration as any of these, and does not offer any service that requires one.</p>
          <p>1.5 Mints: Cocoa Cash does not issue ecash and does not operate, select, recommend, endorse, verify, or monitor any Mint, and keeps no list of Mints. A Mint holds the bitcoin that backs the ecash it issues; your ecash is only a claim on that Mint. The choice of any Mint, and any transaction or relationship you have with it, is solely between you and that Mint. Cocoa Cash has no involvement, responsibility, or liability in any such interaction.</p>
          <p>1.6 Other Copies: The code is open source and can be self-hosted and run by third parties on other domains. We operate only the Site at https://cocoa.cash. We have no control over, do not endorse, and are not responsible for any other copy, and no one else may present a copy as official. Your use of any other copy is at your own risk.</p>
          <p>1.7 Code Disclaimer: The code is public so that anyone can review it, but it is provided without any guarantee of security, error-free operation, or technical support. You decide whether to trust and use it.</p>

          <h2 className="text-xl text-[#4ff4c6]">2. User Responsibilities &amp; Disclaimers</h2>
          <p>2.1 User’s Sole Responsibility: You understand and agree that you use the Site and Services at your own risk and for your own account. You alone are fully responsible for selecting Mints, conducting transactions, and safeguarding your ecash and secret values. The 12-word phrase restores sats you receive after the November 2026 update. Sats you already held still need a token backup from the Seed vault. Clearing site data deletes the wallet. Cocoa Cash cannot recover a lost 12-word phrase, reverse a send, or restore sats if you clear site data or lose your device. Browser bugs, malicious extensions, device compromise, and clearing site data are your risk. Cocoa Cash is not a party to and disclaims any responsibility for any agreements, terms, or disputes between you and any Mint.</p>
          <p>2.2 No Partnership with Mints: Cocoa Cash is not affiliated with, endorsed by, or responsible for any Mint. We make no representations, warranties, or guarantees about any Mint’s integrity, legality, liquidity, or functionality. Your relationship with any Mint, including the issuance, redemption, or valuation of ecash, is solely a matter between you and that Mint. Cocoa Cash is not a party to any transaction between you and any Mint or third party. No agency, partnership, or joint venture relationship is formed by your use of the Site.</p>
          <p>2.3 Risk of Ecash: Ecash is an experimental, bearer-like digital asset that may not be recognized as money, currency, or a store of value. Anyone with the secret value has control over the ecash. You agree to review and understand all risks disclosed in the Risk Disclosure Statement in Section 20 before using ecash.</p>

          <h2 className="text-xl text-[#4ff4c6]">3. Modifications to Terms</h2>
          <p>We may amend or update these Terms at any time without notice. You are advised to review these Terms periodically. Your continued use of the Site or Services after any modifications constitutes acceptance of the updated Terms. If you do not agree, discontinue your use.</p>

          <h2 className="text-xl text-[#4ff4c6]">4. Compliance with Laws</h2>
          <p>4.1 Legal Compliance: Your use of the Site and any Services is void where prohibited by law. You must determine whether your use of ecash and related activities are lawful. You are solely responsible for compliance with all applicable laws, taxes, and regulations.</p>
          <p>4.2 Your Own Compliance: Cocoa Cash does not provide regulated financial, banking, e-money, or payment services (see Section 1.4). You are solely responsible for determining whether your use of ecash or related activities requires any form of license, registration, or compliance with financial regulations in your jurisdiction.</p>

          <h2 className="text-xl text-[#4ff4c6]">5. License to Use the Site</h2>
          <p>Subject to your compliance with these Terms, we grant you a limited, personal, non-exclusive, non-transferable, revocable license to use the Site. We may change, restrict, suspend, or discontinue the Site, in whole or in part, at any time. We cannot suspend, freeze, access, or close your wallet or your ecash, and none of these actions deletes data already in your browser.</p>

          <h2 className="text-xl text-[#4ff4c6]">6. Risks and Limitation of Liability</h2>
          <p>6.1 No Liability for Interactions with Mints: Cocoa Cash is not liable for any transactions, disputes, or issues arising from your dealings with Mints.</p>
          <p>6.2 Assumption of Risk: You accept the risks described in Section 20, including the risk of losing some or all of your ecash permanently.</p>
          <p>6.3 Excluded Losses: To the fullest extent permitted by law, the operators of cocoa.cash are not liable for any loss of ecash, bitcoin, data, profits, or goodwill arising out of or relating to these Terms, the Site, the Services, or any Mint or other third party, under any legal theory.</p>
          <p>6.4 No Warranties: THE SITE AND SERVICES ARE PROVIDED “AS IS” WITHOUT ANY WARRANTIES. WE DISCLAIM ALL WARRANTIES TO THE MAXIMUM EXTENT PERMITTED BY LAW.</p>
          <p>6.5 Limitation of Liability: TO THE FULLEST EXTENT PERMITTED BY LAW, COCOA CASH IS NOT LIABLE FOR INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL, OR PUNITIVE DAMAGES ARISING OUT OF OR RELATED TO THESE TERMS, THE SITE, OR THE SERVICES.</p>
          <p>6.6 Maximum Liability: To the fullest extent permitted by law, the total liability of the operators of cocoa.cash for all claims arising out of or relating to these Terms, the Site, or the Services is limited to the greater of USD 100 and the total amount you paid to the operators in the 12 months before the claim arose.</p>
          <p>6.7 What We Do Not Limit: Nothing in these Terms excludes or limits liability for fraud, willful misconduct, or gross negligence, for death or personal injury caused by negligence, or any other liability that cannot be excluded or limited under the law that applies to you. If you are a consumer, you keep every right, including any statutory warranty, that the mandatory law of your country of residence gives you, and Sections 6.3 to 6.6 apply only to the extent that law allows.</p>

          <h2 className="text-xl text-[#4ff4c6]">7. Indemnification and Release</h2>
          <p>7.1 Indemnity: To the extent permitted by applicable law, you will indemnify the operators of cocoa.cash against third-party claims and reasonable related costs, to the extent caused by your breach of these Terms or your violation of any law or third-party right.</p>
          <p>7.2 Release: Any dispute with a Mint or other third party is solely between you and that party. Subject to limitations that cannot be excluded by law, you release the operators of cocoa.cash from all claims relating to any Mint or other third party. If you are a California resident, you waive California Civil Code Section 1542, which says: “A general release does not extend to claims that the creditor or releasing party does not know or suspect to exist in his or her favor at the time of executing the release and that, if known by him or her, would have materially affected his or her settlement with the debtor or released party.”</p>

          <h2 className="text-xl text-[#4ff4c6]">8. Mediation and Dispute Resolution</h2>
          <p>8.1 Mediation Requirement: If a dispute arises out of or relates to these Terms, the Site, or the Services, the parties agree to first attempt to resolve the dispute through good-faith mediation administered by a reputable mediation provider. Each party shall bear its own costs for the mediation, and the costs of the mediator shall be shared equally.</p>
          <p>8.2 Arbitration Option: If mediation does not resolve the dispute within 30 days (or a mutually agreed period), either party may initiate final and binding arbitration administered by a reputable arbitration provider within the user’s jurisdiction. Arbitration shall be conducted on an individual basis, and class actions or collective proceedings are not permitted.</p>
          <p>8.3 Waiver of Jury Trial: If arbitration is not invoked and the dispute proceeds to court, you waive your right to a trial by jury to the fullest extent permitted by the governing law of your jurisdiction.</p>
          <p>8.4 EU Consumer Rights: If you are residing in the EU, any mandatory statutory rights regarding dispute resolution procedures remain unaffected by this clause. Nothing in this Section 8 shall limit or affect any mandatory rights you may have under EU consumer protection or other applicable statutory laws.</p>

          <h2 className="text-xl text-[#4ff4c6]">9. Prohibited Uses</h2>
          <p>You may not use the Site or Services for unlawful activities, to violate applicable laws, or to engage in market manipulation. We may restrict access to the Site in response to prohibited uses. You agree not to use the Site or Services to engage in any activity that violates applicable anti-money laundering (AML), counter-terrorism financing (CTF), or other financial crime regulations. Any use of the Site or Services for unlawful or fraudulent purposes is strictly prohibited.</p>

          <h2 className="text-xl text-[#4ff4c6]">10. Privacy and Data Protection</h2>
          <p>10.1 Your Wallet Stays on Your Device: Cocoa Cash does not create accounts. Your recovery phrase, ecash, and wallet history stay in your browser on your device and are never sent to us.</p>
          <p>10.2 Limited Request Data: Our hosting provider (Vercel) processes technical request data, such as IP address and browser details, to deliver and protect the Site. We do not use analytics, tracking cookies, or advertising tools.</p>
          <p>10.3 Privacy Policy: Our <Link href="/privacy" className="text-[#4ff4c6] underline">Privacy Policy</Link>, which forms part of these Terms, explains this in more detail. You remain responsible for the security of your device and browser, and for deciding whether to trust the code you run.</p>

          <h2 className="text-xl text-[#4ff4c6]">11. Your Representations and Warranties</h2>
          <p>You represent and warrant you have the right and authority to enter into these Terms and that your use of the Site will be lawful.</p>

          <h2 className="text-xl text-[#4ff4c6]">12. No Investment Advice</h2>
          <p>Cocoa Cash does not provide investment, legal, or tax advice. No fiduciary, advisory, or trust relationship is formed between you and Cocoa Cash by using the Site or Services.</p>

          <h2 className="text-xl text-[#4ff4c6]">13. No Waiver</h2>
          <p>No failure or delay to exercise any right by Cocoa Cash shall constitute a waiver of that right.</p>

          <h2 className="text-xl text-[#4ff4c6]">14. Force Majeure</h2>
          <p>Cocoa Cash is not liable for delays or failures due to events beyond our reasonable control.</p>

          <h2 className="text-xl text-[#4ff4c6]">15. Assignment</h2>
          <p>You may not assign your rights without our consent. We may assign our rights freely.</p>

          <h2 className="text-xl text-[#4ff4c6]">16. Severability</h2>
          <p>If any provision is deemed invalid, remaining provisions remain in effect.</p>

          <h2 className="text-xl text-[#4ff4c6]">17. Electronic Communications; Language</h2>
          <p>By using the Site or Services, you consent to receive communications electronically. We will communicate in English.</p>

          <h2 className="text-xl text-[#4ff4c6]">18. Governing Law</h2>
          <p>18.1 Choice of Law: These Terms and any dispute arising from or related to these Terms, the Site, or the Services shall be governed by the applicable laws of your jurisdiction, without regard to conflict of law principles.</p>
          <p>18.2 Consumer Rights: Nothing in these Terms shall exclude or limit any rights you may have under applicable mandatory consumer protection laws or regulations in your jurisdiction, including any rights under EU law that cannot be lawfully limited or disclaimed.</p>

          <h2 className="text-xl text-[#4ff4c6]">19. E-Sign Consent Policy</h2>
          <p>By using the Site, you consent to receive all communications electronically.</p>

          <h2 className="text-xl text-[#4ff4c6]">20. Risk Disclosure Statement</h2>
          <p>Using ecash involves significant legal, market, liquidity, counterparty, and operational risks. You alone control your wallet, and you can lose some or all of your ecash permanently, with no way to reverse it. You acknowledge and accept these risks, including:</p>
          <ul className="list-disc pl-6 space-y-2">
            <li><strong>Backups:</strong> Your 12-word recovery phrase restores only ecash received after the wallet’s deterministic-backup update in November 2026. Ecash you held before then can be restored only from a token backup exported from the Seed vault. Without your phrase and backups, your ecash cannot be recovered.</li>
            <li><strong>Browser storage:</strong> Your wallet exists only in your browser’s storage for cocoa.cash. Clearing site data, private browsing, storage removal by your browser or operating system, resetting or reinstalling your browser, or losing your device can delete it.</li>
            <li><strong>Web address:</strong> Your wallet data is tied to the cocoa.cash address. If that address becomes unavailable, changes hands, or is compromised, you may lose access to your wallet through it, and code served from it could read your stored data. Keep your recovery phrase and token backups outside the browser.</li>
            <li><strong>Served code:</strong> A defect, a compromised dependency, or an unauthorized change to the code deployed at cocoa.cash could cause loss.</li>
            <li><strong>Your device:</strong> Malware, malicious or compromised browser extensions, shared devices, screen or clipboard capture, and fake copies of this site can steal your recovery phrase or ecash.</li>
            <li><strong>Bearer tokens:</strong> Whoever claims an ecash token or its QR code first gets it. Sent tokens cannot be recalled, and no one can reverse a send.</li>
            <li><strong>Mints:</strong> A Mint can go offline, freeze or refuse redemption, change or retire its keys, impose conditions, be shut down by authorities, become insolvent, or turn out to be a scam. The bitcoin behind your ecash is held by the Mint, not by you or the operators of cocoa.cash.</li>
            <li><strong>Lightning:</strong> Lightning payments can fail or stay pending, fee reserves may not be returned, and invoices expire. You are responsible for the invoices and amounts you enter.</li>
            <li><strong>Experimental software:</strong> Cashu and this wallet are experimental and may contain bugs, including double-spend and synchronization errors that can make ecash unspendable.</li>
            <li><strong>No recovery service:</strong> There is no account, support desk, or recovery service that can restore lost ecash.</li>
          </ul>
          <p>Do not keep more in the software than you can afford to lose. The operators of cocoa.cash cannot recover a lost phrase, reverse a send, restore deleted data, or intervene with any Mint.</p>

          <h2 className="text-xl text-[#4ff4c6]">21. Entire Agreement</h2>
          <p>These Terms represent the entire agreement between you and Cocoa Cash.</p>

          <p className="text-xs text-[#e8fff7]/50 mt-12">Cocoa Cash • Global • Contact: jose@cocoa.cash</p>
        </div>
      </div>
    </div>
  );
}