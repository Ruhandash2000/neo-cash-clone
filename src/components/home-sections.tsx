/**
 * Home Page Additional Content Sections Component
 * Contains "Why Choose Us" features grid, "Have Any Questions?" FAQ accordion,
 * Contact form, and the main Site Footer.
 */

import { useState, type FormEvent, type MouseEvent } from "react";
import {
  BarChart3,
  CreditCard,
  Facebook,
  Instagram,
  Mail,
  MapPin,
  Phone,
  PiggyBank,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  WalletCards,
} from "lucide-react";

import faqIllustration from "../assets/faq-financial-planning-new.png";
import greenLogo from "../assets/neo-green-logo.png";
import purpleLogo from "../assets/neo-purple-logo.png";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { sendContactMessage } from "@/lib/contact.functions";

type HomeLanguage = "en" | "bn";

const features = [
  {
    en: {
      title: "Personalized for you",
      description: "Designed to pick, add, and build features that are tailored to your needs.",
    },
    bn: {
      title: "আপনার উপযোগী অভিজ্ঞতা",
      description: "আপনার প্রতিষ্ঠানের প্রয়োজন অনুযায়ী ফিচার নির্বাচন ও ব্যবহার করার সুবিধা।",
    },
    icon: SlidersHorizontal,
    tone: "violet",
  },
  {
    en: {
      title: "Streamlined payments",
      description: "Streamlined empowers you to establish milestones accordingly.",
    },
    bn: {
      title: "সহজ ও দ্রুত পেমেন্ট",
      description: "টিউশন ফি ও ক্যাম্পাস পেমেন্ট ধাপে ধাপে দ্রুত সম্পন্ন করার সুবিধা।",
    },
    icon: WalletCards,
    tone: "blue",
  },
  {
    en: {
      title: "Digital wallet & cards",
      description: "Manage campus balances and instant fee settlements from one unified wallet.",
    },
    bn: {
      title: "ডিজিটাল ওয়ালেট সুবিধা",
      description: "একটি নিরাপদ ওয়ালেট থেকেই ব্যালেন্স রিচার্জ ও তাৎক্ষণিক ফি পরিশোধ করুন।",
    },
    icon: CreditCard,
    tone: "yellow",
  },
  {
    en: {
      title: "Smart fee tracking",
      description: "Track dues, partial approvals, and verified receipts with zero manual queues.",
    },
    bn: {
      title: "স্মার্ট ফি ট্র্যাকিং",
      description: "বকেয়া ফি, আংশিক অনুমোদন এবং ভেরিফাইড রসিদ সবসময় হাতের নাগালে রাখুন।",
    },
    icon: PiggyBank,
    tone: "violet",
  },
  {
    en: {
      title: "Enhanced privacy",
      description: "Biometric passkeys and institution-scoped security keep your account safe.",
    },
    bn: {
      title: "উন্নত নিরাপত্তা ও প্রাইভেসি",
      description: "বায়োমেট্রিক পাসকি ও প্রতিষ্ঠান-ভিত্তিক নিরাপত্তায় আপনার অ্যাকাউন্ট সুরক্ষিত।",
    },
    icon: ShieldCheck,
    tone: "blue",
  },
  {
    en: {
      title: "Built for growth",
      description: "Real-time institutional financial analytics and clear audit trails.",
    },
    bn: {
      title: "প্রতিষ্ঠানের প্রবৃদ্ধির জন্য",
      description: "রিয়েল-টাইম অ্যানালিটিক্স এবং স্বচ্ছ অডিট ট্রেইলের মাধ্যমে সহজ ব্যবস্থাপনা।",
    },
    icon: BarChart3,
    tone: "yellow",
  },
] as const;

const faqs = [
  {
    en: {
      question: "How does student verification work?",
      answer:
        "Sign in with Google or email, select your institution, and submit your student ID details. Once your institution administrator approves your request, your student dashboard unlocks.",
    },
    bn: {
      question: "শিক্ষার্থী ভেরিফিকেশন কীভাবে কাজ করে?",
      answer:
        "গুগল বা ইমেইল দিয়ে সাইন-ইন করে আপনার প্রতিষ্ঠান নির্বাচন করুন এবং স্টুডেন্ট আইডি জমা দিন। অ্যাডমিন অনুমোদন করলেই ড্যাশবোর্ড চালু হবে।",
    },
  },
  {
    en: {
      question: "Which payment methods are supported?",
      answer:
        "Neo Cash supports wallet payments and SSLCommerz checkout including bKash, Nagad, Rocket, and Visa/Mastercard.",
    },
    bn: {
      question: "কোন কোন পেমেন্ট মাধ্যম ব্যবহার করা যায়?",
      answer:
        "নিও ক্যাশ ওয়ালেট এবং SSLCommerz-এর মাধ্যমে বিকাশ, নগদ, রকেট এবং ভিসা/মাস্টারকার্ড ব্যবহার করে ফি পরিশোধ করা যায়।",
    },
  },
  {
    en: {
      question: "Can I apply for partial or installment fee payment?",
      answer:
        "Yes. Students facing financial hardship can submit a partial payment request with supporting proof directly from the dashboard for administrator review.",
    },
    bn: {
      question: "আংশিক বা কিস্তিতে ফি দেওয়ার আবেদন করা যায় কি?",
      answer:
        "হ্যাঁ। ড্যাশবোর্ড থেকেই প্রয়োজনীয় প্রমাণপত্রসহ আংশিক পেমেন্টের আবেদন করা যায়, যা অ্যাডমিন যাচাই করে অনুমোদন করেন।",
    },
  },
  {
    en: {
      question: "Is biometric login available on mobile?",
      answer:
        "Yes. After signing in with email or Google, open Account & Profile to register your phone's fingerprint or Face ID for one-tap login.",
    },
    bn: {
      question: "মোবাইলে কি বায়োমেট্রিক লগইন ব্যবহার করা যায়?",
      answer:
        "হ্যাঁ। ইমেইল বা গুগল দিয়ে লগইন করার পর Account & Profile থেকে আপনার ফোনের ফিঙ্গারপ্রিন্ট বা Face ID রেজিস্টার করে সহজেই লগইন করতে পারবেন।",
    },
  },
];

const copyByLang = {
  en: {
    whyHeading: "Why Choose Us",
    howHeading: "How It Works",
    howGetStarted: "Get Started",
    howSteps: [
      {
        num: "01",
        title: "Sign in or create an account",
        desc: "Use your email, Google account, or a registered device biometric passkey.",
      },
      {
        num: "02",
        title: "Verify your institution",
        desc: "Select your college or university and submit your student ID for admin approval.",
      },
      {
        num: "03",
        title: "Pay fees & download receipts",
        desc: "Add funds via SSLCommerz, settle tuition or request partial payment, and get instant receipts.",
      },
    ],
    faqHeading: "Have Any Questions?",
    gotMore: "Got more",
    questionsWord: "questions?",
    reachOut: "Reach Out!",
    contactHeading: "Contact Us",
    nameLabel: "Your Name",
    namePlaceholder: "Your name",
    emailLabel: "Email Address",
    emailPlaceholder: "you@example.com",
    messageLabel: "Message",
    messagePlaceholder: "Write your message...",
    send: "Send",
    sending: "Sending...",
    errEmpty: "Please enter your name, email, and message.",
    errEmail: "Please enter a valid email address.",
    sentSuccess: "Thank you — your message has been sent to our team.",
    taglineLine1: "No paperwork. No queues. No cash.",
    taglineLine2: "Only fast, secure, AI-powered automation.",
    contactLabel: "Contact",
    product: "Product",
    overview: "Overview",
    featuresLink: "Features",
    howToUse: "How To Use",
    company: "Company",
    faqLink: "FAQ",
    contactLink: "Contact",
    helpfulLinks: "Helpful Links",
    guideLink: "Quick Guide",
    supportLink: "Support",
    copyright: "Copyright © 2026 Neo. All rights reserved.",
  },
  bn: {
    whyHeading: "কেন নিও ক্যাশ বেছে নেবেন",
    howHeading: "কীভাবে ব্যবহার করবেন",
    howGetStarted: "শুরু করুন",
    howSteps: [
      {
        num: "01",
        title: "সাইন-ইন বা অ্যাকাউন্ট তৈরি করুন",
        desc: "ইমেইল, গুগল অথবা আপনার ডিভাইসের বায়োমেট্রিক পাসকি দিয়ে সহজেই লগইন করুন।",
      },
      {
        num: "02",
        title: "প্রতিষ্ঠান যাচাই সম্পন্ন করুন",
        desc: "আপনার প্রতিষ্ঠান নির্বাচন করে স্টুডেন্ট আইডি জমা দিন। অ্যাডমিন অনুমোদনের পর ড্যাশবোর্ড চালু হবে।",
      },
      {
        num: "03",
        title: "ফি পরিশোধ ও রসিদ সংগ্রহ",
        desc: "SSLCommerz দিয়ে ওয়ালেটে টাকা যোগ করুন, ফি পরিশোধ করুন এবং তাৎক্ষণিক ডিজিটাল রসিদ পান।",
      },
    ],
    faqHeading: "আপনার কোনো প্রশ্ন আছে?",
    gotMore: "আরও কোনো",
    questionsWord: "প্রশ্ন আছে?",
    reachOut: "যোগাযোগ করুন!",
    contactHeading: "যোগাযোগ করুন",
    nameLabel: "আপনার নাম",
    namePlaceholder: "আপনার নাম",
    emailLabel: "ইমেইল ঠিকানা",
    emailPlaceholder: "you@example.com",
    messageLabel: "বার্তা",
    messagePlaceholder: "আপনার বার্তা লিখুন...",
    send: "পাঠান",
    sending: "পাঠানো হচ্ছে...",
    errEmpty: "অনুগ্রহ করে আপনার নাম, ইমেইল এবং বার্তা লিখুন।",
    errEmail: "অনুগ্রহ করে একটি সঠিক ইমেইল ঠিকানা দিন।",
    sentSuccess: "ধন্যবাদ — আপনার বার্তাটি আমাদের ইমেইলে পাঠানো হয়েছে।",
    taglineLine1: "কাগজপত্র নেই। লাইন নেই। নগদ টাকা নেই।",
    taglineLine2: "শুধু দ্রুত, নিরাপদ ও এআই-চালিত অটোমেশন।",
    contactLabel: "যোগাযোগ",
    product: "প্রোডাক্ট",
    overview: "ওভারভিউ",
    featuresLink: "ফিচারসমূহ",
    howToUse: "ব্যবহারবিধি",
    company: "কোম্পানি",
    faqLink: "প্রশ্নোত্তর",
    contactLink: "যোগাযোগ",
    helpfulLinks: "সহায়ক লিংক",
    guideLink: "দ্রুত নির্দেশিকা",
    supportLink: "সাপোর্ট",
    copyright: "কপিরাইট © ২০২৬ নিও। সর্বস্বত্ব সংরক্ষিত।",
  },
} as const;

function SectionHeading({ children, id }: { children: string; id?: string }) {
  return (
    <h2 className="content-heading" id={id}>
      {children}
    </h2>
  );
}

/** "How It Works" Inline 3-Step Section */
function HowItWorks({
  language,
  onGetStarted,
}: {
  language: HomeLanguage;
  onGetStarted: () => void;
}) {
  const t = copyByLang[language];
  return (
    <section id="how-to-use" className="content-section how-section" aria-labelledby="how-heading">
      <div className="content-shell">
        <h2 id="how-heading" className="content-heading">
          {t.howHeading}
        </h2>
        <div className="how-steps-grid">
          {t.howSteps.map((step) => (
            <article className="how-step-card" key={step.num}>
              <span className="how-step-num" aria-hidden="true">
                {step.num}
              </span>
              <h3>{step.title}</h3>
              <p>{step.desc}</p>
            </article>
          ))}
        </div>
        <div className="how-section-cta">
          <Button type="button" className="send-button" onClick={onGetStarted}>
            {t.howGetStarted}
          </Button>
        </div>
      </div>
    </section>
  );
}

/** "Why Choose Us" Feature Cards Section */
function WhyChooseUs({ language }: { language: HomeLanguage }) {
  const t = copyByLang[language];
  return (
    <section id="features" className="content-section why-section" aria-labelledby="why-heading">
      <div className="content-shell">
        <h2 id="why-heading" className="content-heading">
          {t.whyHeading}
        </h2>
        <div className="feature-panel">
          {features.map((item) => {
            const Icon = item.icon;
            const localized = item[language];
            return (
              <article className="feature-item" key={item.en.title}>
                <div className={`feature-icon feature-icon--${item.tone}`} aria-hidden="true">
                  <Icon />
                </div>
                <div>
                  <h3>{localized.title}</h3>
                  <p>{localized.description}</p>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}

/** FAQ Accordion Section */
function Questions({ language }: { language: HomeLanguage }) {
  const t = copyByLang[language];
  return (
    <section id="faq" className="content-section faq-section" aria-labelledby="faq-heading">
      <div className="content-shell">
        <h2 id="faq-heading" className="content-heading">
          {t.faqHeading}
        </h2>
        <div className="faq-layout">
          <div className="faq-art-wrap">
            <img
              src={faqIllustration}
              alt="Financial adviser considering savings and investment questions"
              loading="lazy"
              width={1200}
              height={900}
            />
            <div className="question-note" aria-hidden="true">
              <span>{t.gotMore}</span>
              <strong>{t.questionsWord}</strong>
              <span>{t.reachOut}</span>
            </div>
          </div>
          <Accordion type="single" defaultValue="faq-0" collapsible className="faq-list">
            {faqs.map((faq, index) => {
              const localized = faq[language];
              return (
                <AccordionItem value={`faq-${index}`} className="faq-item" key={faq.en.question}>
                  <AccordionTrigger className="faq-trigger">
                    <span>{localized.question}</span>
                  </AccordionTrigger>
                  <AccordionContent className="faq-answer">{localized.answer}</AccordionContent>
                </AccordionItem>
              );
            })}
          </Accordion>
        </div>
      </div>
    </section>
  );
}

/** User Message / Feedback Form Section */
function Contact({ language }: { language: HomeLanguage }) {
  const t = copyByLang[language];
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const submitMessage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (sending) return;
    const cleanName = name.trim();
    const cleanEmail = email.trim();
    const cleanMessage = message.trim();

    if (!cleanName || !cleanEmail || !cleanMessage) {
      setStatus({ tone: "error", text: t.errEmpty });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setStatus({ tone: "error", text: t.errEmail });
      return;
    }

    setSending(true);
    setStatus(null);
    try {
      const result = await sendContactMessage({
        data: { name: cleanName, email: cleanEmail, message: cleanMessage },
      });

      if (result.ok) {
        setName("");
        setEmail("");
        setMessage("");
        setStatus({
          tone: "success",
          text: result.needsActivation ? result.message : t.sentSuccess,
        });
        return;
      }

      if (!result.useClientFormSubmit) {
        setStatus({ tone: "error", text: result.error });
        return;
      }

      const formRes = await fetch("https://formsubmit.co/ajax/ruhandashdibya.ed@gmail.com", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          name: cleanName,
          email: cleanEmail,
          message: cleanMessage,
          _subject: `[Neo Cash Contact] Message from ${cleanName}`,
          _replyto: cleanEmail,
          _template: "table",
        }),
      });

      const body = (await formRes.json().catch(() => null)) as {
        success?: string | boolean;
        message?: string;
      } | null;
      const bodyMsg = body?.message ?? "";
      const isSuccess = formRes.ok && (body?.success === true || body?.success === "true");

      if (!isSuccess) {
        if (/activate/i.test(bodyMsg)) {
          setStatus({
            tone: "success",
            text:
              language === "bn"
                ? "ruhandashdibya.ed@gmail.com-এ একটি অ্যাক্টিভেশন মেইল পাঠানো হয়েছে। ইনবক্স/স্প্যাম থেকে কনফার্ম করে আবার পাঠান।"
                : "One-time activation email sent to ruhandashdibya.ed@gmail.com. Please confirm it in your inbox (or Spam), then submit again.",
          });
          return;
        }
        setStatus({
          tone: "error",
          text:
            bodyMsg ||
            (language === "bn"
              ? "ইমেইল পাঠানো যায়নি। সরাসরি ruhandashdibya.ed@gmail.com-এ মেইল করুন।"
              : "Could not deliver your message right now. Please email ruhandashdibya.ed@gmail.com directly."),
        });
        return;
      }

      setName("");
      setEmail("");
      setMessage("");
      setStatus({
        tone: "success",
        text: t.sentSuccess,
      });
    } catch {
      setStatus({
        tone: "error",
        text:
          language === "bn"
            ? "বার্তা পাঠানো যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।"
            : "Could not send message right now. Please try again.",
      });
    } finally {
      setSending(false);
    }
  };

  return (
    <section id="contact" className="content-section contact-section" aria-labelledby="contact-heading">
      <div className="content-shell">
        <SectionHeading id="contact-heading">{t.contactHeading}</SectionHeading>
        <form className="contact-panel" onSubmit={(event) => void submitMessage(event)}>
          <div className="contact-fields">
            <div>
              <label className="sr-only" htmlFor="neo-contact-name">
                {t.nameLabel}
              </label>
              <input
                id="neo-contact-name"
                type="text"
                value={name}
                disabled={sending}
                onChange={(event) => {
                  setName(event.target.value);
                  if (status) setStatus(null);
                }}
                placeholder={t.namePlaceholder}
                autoComplete="name"
              />
            </div>
            <div>
              <label className="sr-only" htmlFor="neo-contact-email">
                {t.emailLabel}
              </label>
              <input
                id="neo-contact-email"
                type="email"
                value={email}
                disabled={sending}
                onChange={(event) => {
                  setEmail(event.target.value);
                  if (status) setStatus(null);
                }}
                placeholder={t.emailPlaceholder}
                autoComplete="email"
              />
            </div>
          </div>

          <div>
            <label className="sr-only" htmlFor="neo-message">
              {t.messageLabel}
            </label>
            <textarea
              id="neo-message"
              value={message}
              disabled={sending}
              onChange={(event) => {
                setMessage(event.target.value);
                if (status) setStatus(null);
              }}
              placeholder={t.messagePlaceholder}
              rows={4}
            />
          </div>

          <div className="contact-actions">
            <p
              aria-live="polite"
              style={{
                color: status?.tone === "error" ? "#991B1B" : undefined,
                fontWeight: 600,
              }}
            >
              {status?.text ?? ""}
            </p>
            <Button type="submit" className="send-button" disabled={sending}>
              <Send aria-hidden="true" />
              {sending ? t.sending : t.send}
            </Button>
          </div>
        </form>
      </div>
    </section>
  );
}

/** Global Footer Component */
function Footer({
  theme,
  language,
  onScrollToSection,
}: {
  theme: "purple" | "green";
  language: HomeLanguage;
  onScrollToSection?: ((id: string) => void) | undefined;
}) {
  const t = copyByLang[language];

  const footerColumns: Array<{
    title: string;
    links: Array<{ label: string; href: string }>;
  }> = [
    {
      title: t.product,
      links: [
        { label: t.overview, href: "#top" },
        { label: t.featuresLink, href: "#features" },
        { label: t.howToUse, href: "#how-to-use" },
      ],
    },
    {
      title: t.company,
      links: [
        { label: t.faqLink, href: "#faq" },
        { label: t.contactLink, href: "#contact" },
      ],
    },
    {
      title: t.helpfulLinks,
      links: [
        { label: t.guideLink, href: "#how-to-use" },
        { label: t.supportLink, href: "#contact" },
      ],
    },
  ];

  const scrollToSection = (event: MouseEvent<HTMLAnchorElement>, href: string) => {
    const id = href.replace(/^#/, "");
    const target = document.getElementById(id);
    if (!target) return;
    event.preventDefault();
    if (onScrollToSection) {
      onScrollToSection(id);
    } else {
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  return (
    <footer className="site-footer">
      <div className="footer-shell">
        <div className="footer-brand">
          <a
            href="#top"
            className="footer-logo"
            aria-label="Neo home"
            onClick={(event) => scrollToSection(event, "#top")}
          >
            <img
              src={theme === "purple" ? purpleLogo : greenLogo}
              alt="Neo"
              width={110}
              height={64}
            />
          </a>
          <p>
            {t.taglineLine1}
            <br />
            {t.taglineLine2}
          </p>
          <h2>{t.contactLabel}</h2>
          <address>
            <a href="tel:+8801978336562">
              <Phone aria-hidden="true" />
              01978336562
            </a>
            <a href="mailto:ruhandashdibya.ed@gmail.com">
              <Mail aria-hidden="true" />
              ruhandashdibya.ed@gmail.com
            </a>
            <span>
              <MapPin aria-hidden="true" />
              ABC College
            </span>
          </address>
        </div>

        <div className="footer-nav-wrap">
          <nav className="footer-columns" aria-label="Footer navigation">
            {footerColumns.map((column) => (
              <div key={column.title}>
                <h2>{column.title}</h2>
                <ul>
                  {column.links.map((link) => (
                    <li key={link.label}>
                      <a href={link.href} onClick={(event) => scrollToSection(event, link.href)}>
                        {link.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
          <div className="social-links" aria-label="Social media">
            <a
              href="https://www.instagram.com/ruhandibyadash"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Instagram"
            >
              <Instagram />
            </a>
            <a
              href="https://www.facebook.com/RuhanDibyaDash"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Facebook"
            >
              <Facebook />
            </a>
          </div>
        </div>
        <p className="copyright">{t.copyright}</p>
      </div>
    </footer>
  );
}

/** Home Content Wrapper containing all additional home page sections */
export function HomeSections({
  theme,
  language,
  onGetStarted,
  onScrollToSection,
}: {
  theme: "purple" | "green";
  language: HomeLanguage;
  onGetStarted: () => void;
  onScrollToSection?: ((id: string) => void) | undefined;
}) {
  return (
    <div className={`home-content theme-${theme}`}>
      <HowItWorks language={language} onGetStarted={onGetStarted} />
      <WhyChooseUs language={language} />
      <Questions language={language} />
      <Contact language={language} />
      <Footer theme={theme} language={language} onScrollToSection={onScrollToSection} />
    </div>
  );
}
