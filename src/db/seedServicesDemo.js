import { ServicesSection } from "../modules/services/services.model.js";
import { upsertDemoSection } from "./seedUtils.js";

export const defaultServices = {
  sectionBadgeLabel: "Services",
  heading: "Everything you need to go from idea to impact.",
  description:
    "We can own the full journey or plug into existing teams for specific streams like growth, design or engineering.",
  ctaLabel: "Explore this service",
  items: [
    {
      iconKey: "Code",
      title: "Website Development",
      desc: "Professional, responsive and SEO-friendly websites for businesses and brands.",
    },
    {
      iconKey: "Smartphone",
      title: "Mobile App Development",
      desc: "Custom Android and iOS applications to digitize your business and reach more users.",
    },
    {
      iconKey: "Layers",
      title: "Custom Software Development",
      desc: "Business-specific software, automation and workflow solutions tailored to your needs.",
    },
    {
      iconKey: "Users",
      title: "CRM & ERP Solutions",
      desc: "Manage customers, operations, team and business processes with powerful CRM & ERP systems.",
    },
    {
      iconKey: "Globe",
      title: "WhatsApp Automation",
      desc: "Automate messages, notifications, lead follow-ups and customer support on WhatsApp.",
    },
    {
      iconKey: "TrendingUp",
      title: "Digital Marketing",
      desc: "Grow your business online with social media, ads, content and performance marketing.",
    },
    {
      iconKey: "Palette",
      title: "UI/UX & Branding",
      desc: "Modern, user-friendly and conversion-focused designs for web and mobile products.",
    },
    {
      iconKey: "Lightbulb",
      title: "Software Maintenance & Support",
      desc: "Ongoing support, updates and performance optimization for your software systems.",
    },
  ].map((item) => ({ ...item, features: [item.desc] })),
  isVisible: true,
  publishStatus: "published",
  displayOrder: 1,
  createdBy: "system-seed",
  updatedBy: "system-seed",
  softDelete: false,
};

export async function seedServicesDemo({ upsert = false } = {}) {
  if (upsert) {
    await upsertDemoSection(ServicesSection, defaultServices, "demo services section");
    return;
  }

  const existing = await ServicesSection.countDocuments({ softDelete: false });
  if (existing > 0) return;
  await ServicesSection.create(defaultServices);
  console.log("Seeded demo services section");
}
