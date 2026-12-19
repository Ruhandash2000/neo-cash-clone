/**
 * Idempotent provisioning script for all 206 Bangladesh universities & technical institutes
 * from the UGC / DTE directory Excel.
 *
 * - Upserts all 206 institutions into public.institutions (is_verified = true, is_active = true)
 * - Leaves Dhaka City College (dhaka-city-college) completely untouched
 * - Creates 1 Admin (<id>-admin@neocash.ai) and 1 Head (<id>-head@neocash.ai) account
 *   for every institution with password = exact institution name
 * - Writes a local credentials reference report when --report=<path> is provided
 *
 * Usage:
 *   node scripts/seed-bangladesh-institutions.mjs [--report=<output-md-path>]
 */

import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const EXISTING_ID_BY_NAME = new Map([
  ["University of Dhaka", "dhaka-university"],
  ["Bangladesh University of Engineering & Technology", "buet"],
  ["BRAC University", "brac-university"],
  ["North South University", "nsu"],
  ["Ahsanullah University of Science and Technology", "aust"],
  ["Independent University, Bangladesh", "iub"],
  ["Daffodil International University", "diu"],
  ["East West University", "east-west"],
  ["American International University-Bangladesh", "aiub"],
  ["Stamford University Bangladesh", "stamford"],
  ["Dhaka University of Engineering & Technology", "duet"],
  ["Dhaka International University", "dhaka-international"],
  ["University of Chittagong", "chittagong-university"],
  ["Chittagong University of Engineering & Technology", "cuet"],
  ["Premier University", "premier-university"],
  ["University of Rajshahi", "rajshahi-university"],
  ["Rajshahi University of Engineering & Technology", "ruet"],
  ["Khulna University", "khulna-university"],
  ["Khulna University of Engineering & Technology", "kuet"],
  ["Dhaka Govt. Polytechnic Institute", "dhaka-polytechnic"],
  ["Bangladesh Army International University of Science & Technology, Cumilla", "baiust-cumilla"],
]);

// [name, type, location, website]
const RAW_DIRECTORY = [
  // ── 55 Public Universities (UGC) ──
  ["University of Dhaka", "Public University", "Dhaka", "www.du.ac.bd"],
  ["University of Rajshahi", "Public University", "Rajshahi", "www.ru.ac.bd"],
  ["Bangladesh Agricultural University", "Public University", "Mymensingh", "www.bau.edu.bd"],
  ["Bangladesh University of Engineering & Technology", "Public University", "Dhaka", "www.buet.ac.bd"],
  ["University of Chittagong", "Public University", "Chattogram", "www.cu.ac.bd"],
  ["Jahangirnagar University", "Public University", "Savar, Dhaka", "www.juniv.edu"],
  ["Islamic University, Bangladesh", "Public University", "Kushtia", "www.iu.ac.bd"],
  ["Shahjalal University of Science & Technology", "Public University", "Sylhet", "www.sust.edu"],
  ["Khulna University", "Public University", "Khulna", "www.ku.ac.bd"],
  ["National University", "Public University", "Gazipur", "www.nu.edu.bd"],
  ["Bangladesh Open University", "Public University", "Gazipur", "www.bou.ac.bd"],
  ["Bangladesh Medical University", "Public University", "Dhaka", "www.bmu.ac.bd"],
  ["Gazipur Agricultural University", "Public University", "Gazipur", "https://gau.edu.bd/"],
  ["Hajee Mohammad Danesh Science & Technology University", "Public University", "Dinajpur", "www.hstu.ac.bd"],
  ["Mawlana Bhashani Science & Technology University", "Public University", "Tangail", "www.mbstu.ac.bd"],
  ["Patuakhali Science and Technology University", "Public University", "Patuakhali", "www.pstu.ac.bd"],
  ["Sher-e-Bangla Agricultural University", "Public University", "Dhaka", "www.sau.edu.bd"],
  ["Chittagong University of Engineering & Technology", "Public University", "Chattogram", "www.cuet.ac.bd"],
  ["Rajshahi University of Engineering & Technology", "Public University", "Rajshahi", "www.ruet.ac.bd"],
  ["Khulna University of Engineering & Technology", "Public University", "Khulna", "www.kuet.ac.bd"],
  ["Dhaka University of Engineering & Technology", "Public University", "Gazipur", "www.duet.ac.bd"],
  ["Noakhali Science & Technology University", "Public University", "Noakhali", "www.nstu.edu.bd"],
  ["Jagannath University", "Public University", "Dhaka", "www.jnu.ac.bd"],
  ["Comilla University", "Public University", "Cumilla", "www.cou.ac.bd"],
  ["Jatiya Kabi Kazi Nazrul Islam University", "Public University", "Mymensingh", "www.jkkniu.edu.bd"],
  ["Chittagong Veterinary and Animal Sciences University", "Public University", "Chattogram", "www.cvasu.ac.bd"],
  ["Sylhet Agricultural University", "Public University", "Sylhet", "www.sau.ac.bd"],
  ["Jashore University of Science & Technology", "Public University", "Jashore", "www.just.edu.bd"],
  ["Pabna University of Science and Technology", "Public University", "Pabna", "www.pust.ac.bd"],
  ["Begum Rokeya University, Rangpur", "Public University", "Rangpur", "www.brur.ac.bd"],
  ["Bangladesh University of Professionals", "Public University", "Dhaka", "www.bup.edu.bd"],
  ["Gopalganj Science & Technology University", "Public University", "Gopalganj", "www.gstu.edu.bd"],
  ["Bangladesh University of Textiles", "Public University", "Dhaka", "www.butex.edu.bd"],
  ["University of Barishal", "Public University", "Barishal", "www.bu.ac.bd"],
  ["Rangamati Science and Technology University", "Public University", "Rangamati", "www.rmstu.edu.bd"],
  ["Bangladesh Maritime University", "Public University", "Dhaka", "https://bmu.edu.bd/"],
  ["Islamic Arabic University", "Public University", "Dhaka", "www.iau.edu.bd"],
  ["Chittagong Medical University", "Public University", "Chattogram", "www.cmu.edu.bd"],
  ["Rajshahi Medical University", "Public University", "Rajshahi", "www.rmu.edu.bd"],
  ["Rabindra University, Bangladesh", "Public University", "Sirajganj", "www.rub.ac.bd"],
  ["University of Frontier Technology, Bangladesh", "Public University", "Gazipur", "www.uftb.ac.bd"],
  ["Netrokona University", "Public University", "Netrokona", "https://neu.ac.bd/"],
  ["Khulna Agricultural University", "Public University", "Khulna", "www.kau.edu.bd"],
  ["Jamalpur Science and Technology University", "Public University", "Jamalpur", "https://bsfmstu.ac.bd/"],
  ["Sylhet Medical University", "Public University", "Sylhet", "www.bsfmmu.edu.bd"],
  ["Aviation and Aerospace University, Bangladesh", "Public University", "Lalmonirhat", "www.aaub.edu.bd"],
  ["Chandpur Science and Technology University", "Public University", "Chandpur", "www.cstu.ac.bd"],
  ["Kishoreganj University", "Public University", "Kishoreganj", "bsmru.ac.bd"],
  ["Hobiganj Agricultural University", "Public University", "Habiganj", "www.hau.ac.bd"],
  ["Khulna Medical University", "Public University", "Khulna", "www.shmu.ac.bd"],
  ["Kurigram Agricultural University", "Public University", "Kurigram", "www.kuriau.edu.bd"],
  ["Sunamganj Science and Technology University", "Public University", "Sunamganj", "www.sstu.ac.bd"],
  ["Pirojpur Science & Technology University", "Public University", "Pirojpur", "www.prstu.ac.bd"],
  ["University of Bogura", "Public University", "Bogura", "www.ub.ac.bd"],
  ["Dhaka Central University", "Public University", "Dhaka", "https://dcu.ac.bd"],

  // ── 105 Private Universities (UGC) ──
  ["North South University", "Private University", "Bangladesh", "www.northsouth.edu"],
  ["University of Science & Technology Chittagong", "Private University", "Bangladesh", "www.ustc.edu.bd"],
  ["Independent University, Bangladesh", "Private University", "Bangladesh", "www.iub.edu.bd"],
  ["Central Women's University", "Private University", "Bangladesh", "www.cwu.edu.bd"],
  ["International University of Business Agriculture & Technology", "Private University", "Bangladesh", "www.iubat.edu"],
  ["International Islamic University Chittagong", "Private University", "Bangladesh", "www.iiuc.ac.bd"],
  ["Ahsanullah University of Science and Technology", "Private University", "Bangladesh", "www.aust.edu"],
  ["American International University-Bangladesh", "Private University", "Bangladesh", "www.aiub.ac.bd"],
  ["East West University", "Private University", "Bangladesh", "www.ewubd.edu"],
  ["University of Asia Pacific", "Private University", "Bangladesh", "www.uap-bd.edu"],
  ["Gono Bishwabidyalay", "Private University", "Bangladesh", "www.gonouniversity.edu.bd"],
  ["The People's University of Bangladesh", "Private University", "Bangladesh", "www.pub.ac.bd"],
  ["Asian University of Bangladesh", "Private University", "Bangladesh", "www.aub.ac.bd"],
  ["Dhaka International University", "Private University", "Bangladesh", "www.diu.ac"],
  ["Manarat International University", "Private University", "Bangladesh", "www.manarat.ac.bd"],
  ["BRAC University", "Private University", "Bangladesh", "www.bracu.ac.bd"],
  ["Bangladesh University", "Private University", "Bangladesh", "www.bu.edu.bd"],
  ["Leading University", "Private University", "Bangladesh", "www.lus.ac.bd"],
  ["BGC Trust University Bangladesh", "Private University", "Bangladesh", "www.bgctub.ac.bd"],
  ["Sylhet International University", "Private University", "Bangladesh", "www.siu.edu.bd"],
  ["University of Development Alternative", "Private University", "Bangladesh", "www.uoda.edu.bd"],
  ["Premier University", "Private University", "Bangladesh", "www.puc.ac.bd"],
  ["Southeast University", "Private University", "Bangladesh", "www.seu.edu.bd"],
  ["Daffodil International University", "Private University", "Bangladesh", "www.daffodilvarsity.edu.bd"],
  ["Stamford University Bangladesh", "Private University", "Bangladesh", "www.stamforduniversity.edu.bd"],
  ["State University of Bangladesh", "Private University", "Bangladesh", "https://www.sub.ac.bd"],
  ["City University", "Private University", "Bangladesh", "www.cityuniversity.ac.bd"],
  ["Prime University", "Private University", "Bangladesh", "www.primeuniversity.edu.bd"],
  ["Northern University Bangladesh", "Private University", "Bangladesh", "www.nub.ac.bd"],
  ["Southern University Bangladesh", "Private University", "Bangladesh", "www.southern.edu.bd"],
  ["Green University of Bangladesh", "Private University", "Bangladesh", "www.green.edu.bd"],
  ["Pundra University of Science & Technology", "Private University", "Bangladesh", "www.pundrauniversity.ac.bd"],
  ["World University of Bangladesh", "Private University", "Bangladesh", "www.wub.edu.bd"],
  ["Shanto-Mariam University of Creative Technology", "Private University", "Bangladesh", "www.smuct.ac.bd"],
  ["The Millennium University", "Private University", "Bangladesh", "www.themillenniumuniversity.edu.bd"],
  ["Eastern University", "Private University", "Bangladesh", "www.easternuni.edu.bd"],
  ["Metropolitan University", "Private University", "Bangladesh", "www.metrouni.edu.bd"],
  ["Uttara University", "Private University", "Bangladesh", "www.uttarauniversity.edu.bd"],
  ["United International University", "Private University", "Bangladesh", "www.uiu.ac.bd"],
  ["University of South Asia", "Private University", "Bangladesh", "www.southasiauni.ac.bd"],
  ["Victoria University of Bangladesh", "Private University", "Bangladesh", "www.vub.edu.bd"],
  ["Bangladesh University of Business & Technology", "Private University", "Bangladesh", "www.bubt.edu.bd"],
  ["Presidency University", "Private University", "Bangladesh", "www.presidency.edu.bd"],
  ["University of Information Technology & Sciences", "Private University", "Bangladesh", "www.uits.edu.bd"],
  ["Primeasia University", "Private University", "Bangladesh", "www.primeasia.edu.bd"],
  ["Royal University of Dhaka", "Private University", "Bangladesh", "www.royal.edu.bd"],
  ["University of Liberal Arts Bangladesh", "Private University", "Bangladesh", "www.ulab.edu.bd"],
  ["Atish Dipankar University of Science & Technology", "Private University", "Bangladesh", "www.adust.edu.bd"],
  ["Bangladesh Islami University", "Private University", "Bangladesh", "www.biu.ac.bd"],
  ["ASA University Bangladesh", "Private University", "Bangladesh", "www.asaub.edu.bd"],
  ["East Delta University", "Private University", "Bangladesh", "www.eastdelta.edu.bd"],
  ["Varendra University", "Private University", "Bangladesh", "www.vu.edu.bd"],
  ["Hamdard University Bangladesh", "Private University", "Bangladesh", "www.hamdarduniversity.edu.bd"],
  ["BGMEA University of Fashion & Technology", "Private University", "Bangladesh", "www.buft.edu.bd"],
  ["North East University Bangladesh", "Private University", "Bangladesh", "www.neub.edu.bd"],
  ["First Capital University of Bangladesh", "Private University", "Bangladesh", "www.fcub.edu.bd"],
  ["Ishakha International University, Bangladesh", "Private University", "Bangladesh", "www.ishakha.edu.bd"],
  ["Z.H Sikder University of Science & Technology", "Private University", "Bangladesh", "www.zhsust.edu.bd"],
  ["Exim Bank Agricultural University, Bangladesh", "Private University", "Bangladesh", "www.ebaub.edu.bd"],
  ["North Western University", "Private University", "Bangladesh", "www.nwu.ac.bd"],
  ["Khwaja Yunus Ali University", "Private University", "Bangladesh", "www.kyau.edu.bd"],
  ["Sonargaon University", "Private University", "Bangladesh", "www.su.edu.bd"],
  ["Feni University", "Private University", "Bangladesh", "www.feniuniversity.ac.bd"],
  ["Britannia University", "Private University", "Bangladesh", "www.britannia.edu.bd"],
  ["Port City International University", "Private University", "Bangladesh", "www.portcity.edu.bd"],
  ["Bangladesh University of Health Sciences", "Private University", "Bangladesh", "www.buhs.ac.bd"],
  ["Chittagong Independent University", "Private University", "Bangladesh", "www.ciu.edu.bd"],
  ["Notre Dame University Bangladesh", "Private University", "Bangladesh", "www.ndub.edu.bd"],
  ["Times University, Bangladesh", "Private University", "Bangladesh", "www.timesuniversitybd.com"],
  ["North Bengal International University", "Private University", "Bangladesh", "www.nbiu.edu.bd"],
  ["Fareast International University", "Private University", "Bangladesh", "www.fiu.edu.bd"],
  ["Rajshahi Science & Technology University", "Private University", "Bangladesh", "www.rstu.edu.bd"],
  ["Brahmaputra International University", "Private University", "Bangladesh", "www.briu.ac.bd"],
  ["Cox's Bazar International University", "Private University", "Bangladesh", "www.cbiu.ac.bd"],
  ["R. P. Shaha University", "Private University", "Bangladesh", "www.rpsu.edu.bd"],
  ["German University Bangladesh", "Private University", "Bangladesh", "www.gub.edu.bd"],
  ["Global University Bangladesh", "Private University", "Bangladesh", "www.globaluniversity.edu.bd"],
  ["CCN University of Science & Technology", "Private University", "Bangladesh", "www.ccnust.ac.bd"],
  ["Bangladesh Army University of Science and Technology, Saidpur", "Private University", "Bangladesh", "www.baust.edu.bd"],
  ["Bangladesh Army University of Engineering and Technology, Qadirabad", "Private University", "Bangladesh", "www.bauet.ac.bd"],
  ["Bangladesh Army International University of Science & Technology, Cumilla", "Private University", "Bangladesh", "www.baiust.ac.bd"],
  ["University of Scholars", "Private University", "Bangladesh", "www.ius.edu.bd"],
  ["Canadian University of Bangladesh", "Private University", "Bangladesh", "www.cub.edu.bd"],
  ["N.P.I University of Bangladesh", "Private University", "Bangladesh", "www.npiub.edu.bd"],
  ["Northern University of Business & Technology, Khulna", "Private University", "Bangladesh", "www.nubtkhulna.ac.bd"],
  ["Rabindra Maitree University, Kushtia", "Private University", "Bangladesh", "www.rmu.ac.bd"],
  ["University of Creative Technology, Chittagong", "Private University", "Bangladesh", "www.uctc.edu.bd"],
  ["Central University of Science and Technology", "Private University", "Bangladesh", "www.cust.ac.bd"],
  ["Tagore University of Creative Arts", "Private University", "Bangladesh", "www.tuca.edu.bd"],
  ["University of Global Village", "Private University", "Bangladesh", "www.ugv.edu.bd"],
  ["Anwer Khan Modern University", "Private University", "Bangladesh", "www.akmu.edu.bd"],
  ["ZNRF University of Management Sciences", "Private University", "Bangladesh", "www.zums.edu.bd"],
  ["Ahsania Mission University of Science and Technology", "Private University", "Bangladesh", "www.amust.ac.bd"],
  ["Khulna Khan Bahadur Ahsanullah University", "Private University", "Bangladesh", "www.kkbau.ac.bd"],
  ["Bandarban University", "Private University", "Bangladesh", "www.bubban.ac.bd"],
  ["Trust University, Barishal", "Private University", "Bangladesh", "www.trustuniversity.edu.bd"],
  ["International Standard University", "Private University", "Bangladesh", "www.isu.ac.bd"],
  ["University of Brahmanbaria", "Private University", "Bangladesh", "www.uob.edu.bd"],
  ["R.T.M Al-Kabir Technical University", "Private University", "Bangladesh", "www.rtm-aktu.edu.bd"],
  ["Dr. Momtaz Begum University of Science and Technology", "Private University", "Bangladesh", "www.must.ac.bd"],
  ["Chattogram BGMEA University of Fashion and Technology", "Private University", "Bangladesh", "www.cbuft.edu.bd"],
  ["Bangladesh Army University of Science and Technology, Khulna", "Private University", "Bangladesh", "www.baustkhulna.ac.bd"],
  ["Teesta University, Rangpur", "Private University", "Bangladesh", "www.teestauniversity.ac.bd"],
  ["International Islami University of Science and Technology Bangladesh", "Private University", "Bangladesh", "www.iiustb.ac.bd"],
  ["Lalon University of Science and Arts", "Private University", "Bangladesh", "https://lusa.ac.bd"],

  // ── 4 Govt. Engineering Colleges (DTE) ──
  ["Barisal Engineering College", "Engineering College", "Barishal", "barisal-eng.portal.gov.bd"],
  ["Faridpur Engineering College", "Engineering College", "Faridpur", "fec.ac.bd"],
  ["Mymensingh Engineering College", "Engineering College", "Mymensingh", "mec.ac.bd"],
  ["Sylhet Engineering College", "Engineering College", "Sylhet", "sec.ac.bd"],

  // ── 42 Govt. Polytechnic & Technical Institutes (DTE) ──
  ["Barguna Govt. Polytechnic Institute", "Polytechnic", "Barguna", "polytechnic.barguna.gov.bd"],
  ["Barisal Govt. Polytechnic Institute", "Polytechnic", "Barishal", "barishalpoly.gov.bd"],
  ["Bhola Govt. Polytechnic Institute", "Polytechnic", "Bhola", "bhola.polytech.gov.bd"],
  ["Patuakhali Govt. Polytechnic Institute", "Polytechnic", "Patuakhali", "patuakhali.polytech.gov.bd"],
  ["Brahmanbaria Govt. Polytechnic Institute", "Polytechnic", "Brahmanbaria", "brahmanbaria.polytech.gov.bd"],
  ["Chandpur Govt. Polytechnic Institute", "Polytechnic", "Chandpur", "chandpur.polytech.gov.bd"],
  ["Chattogram Govt. Polytechnic Institute", "Polytechnic", "Chattogram", "chattogram.polytech.gov.bd"],
  ["Chattogram Mohila Govt. Polytechnic Institute", "Polytechnic", "Chattogram", "cmpi.polytech.gov.bd"],
  ["Cumilla Govt. Polytechnic Institute", "Polytechnic", "Cumilla", "cumilla.polytech.gov.bd"],
  ["Bangladesh Govt. Survey Institute", "Polytechnic", "Cumilla", "bsi.polytech.gov.bd"],
  ["Coxsbazar Govt. Polytechnic Institute", "Polytechnic", "Cox's Bazar", "coxsbazar.polytech.gov.bd"],
  ["Feni Govt. Computer Institute", "Polytechnic", "Feni", "fci.polytech.gov.bd"],
  ["Feni Govt. Polytechnic Institute", "Polytechnic", "Feni", "feni.polytech.gov.bd"],
  ["Lakshmipur Govt. Polytechnic Institute", "Polytechnic", "Lakshmipur", "lpi.edu.bd"],
  ["Bangladesh Sweden Govt. Polytechnic Institute", "Polytechnic", "Rangamati", "bspi.polytech.gov.bd"],
  ["Bangladesh Govt. Institute of Glass and Ceramics", "Polytechnic", "Dhaka", "bigc.polytech.gov.bd"],
  ["Dhaka Govt. Polytechnic Institute", "Polytechnic", "Dhaka", "dhaka.polytech.gov.bd"],
  ["Dhaka Mohila Govt. Polytechnic Institute", "Polytechnic", "Dhaka", "dmpi.polytech.gov.bd"],
  ["Govt. Graphic Arts Institute", "Polytechnic", "Dhaka", "gai.polytech.gov.bd"],
  ["Faridpur Govt. Polytechnic Institute", "Polytechnic", "Faridpur", "polytechnic.faridpur.gov.bd"],
  ["Gopalganj Govt. Polytechnic Institute", "Polytechnic", "Gopalganj", "gopalganj.polytech.gov.bd"],
  ["Kishoreganj Govt. Polytechnic Institute", "Polytechnic", "Kishoreganj", "kishoreganj.polytech.gov.bd"],
  ["Munshiganj Govt. Polytechnic Institute", "Polytechnic", "Munshiganj", "munshiganj.polytech.gov.bd"],
  ["Narsingdi Govt. Polytechnic Institute", "Polytechnic", "Narsingdi", "npi.narsingdi.gov.bd"],
  ["Shariatpur Govt. Polytechnic Institute", "Polytechnic", "Shariatpur", "shariatpur.polytech.gov.bd"],
  ["Tangail Govt. Polytechnic Institute", "Polytechnic", "Tangail", "tangail.polytech.gov.bd"],
  ["Jessore Govt. Polytechnic Institute", "Polytechnic", "Jashore", "polytechnic.jessore.gov.bd"],
  ["Jhenaidah Govt. Polytechnic Institute", "Polytechnic", "Jhenaidah", "jhenaidah.polytech.gov.bd"],
  ["Khulna Govt. Polytechnic Institute", "Polytechnic", "Khulna", "khulna.polytech.gov.bd"],
  ["Khulna Mohila Govt. Polytechnic Institute", "Polytechnic", "Khulna", "kmpi.polytech.gov.bd"],
  ["Kushtia Govt. Polytechnic Institute", "Polytechnic", "Kushtia", "kushtia.polytech.gov.bd"],
  ["Magura Govt. Polytechnic Institute", "Polytechnic", "Magura", "magura.polytech.gov.bd"],
  ["Satkhira Govt. Polytechnic Institute", "Polytechnic", "Satkhira", "polytechnic.satkhira.gov.bd"],
  ["Mymensingh Govt. Polytechnic Institute", "Polytechnic", "Mymensingh", "mpi.polytech.gov.bd"],
  ["Sherpur Govt. Polytechnic Institute", "Polytechnic", "Sherpur", "sherpur.polytech.gov.bd"],
  ["Bogura Govt. Polytechnic Institute", "Polytechnic", "Bogura", "bogura.polytech.gov.bd"],
  ["Chapainawabganj Govt. Polytechnic Institute", "Polytechnic", "Chapainawabganj", "cnpi.chapainawabganj.gov.bd"],
  ["Naogaon Govt. Polytechnic Institute", "Polytechnic", "Naogaon", "naogaonpoly.naogaon.gov.bd"],
  ["Pabna Govt. Polytechnic Institute", "Polytechnic", "Pabna", "pabna.polytech.gov.bd"],
  ["Rajshahi Govt. Polytechnic Institute", "Polytechnic", "Rajshahi", "rajshahi.polytech.gov.bd"],
  ["Rajshahi Mohila Govt. Polytechnic Institute", "Polytechnic", "Rajshahi", "rmpi.polytech.gov.bd"],
  ["Rajshahi Govt. Survey Institute", "Polytechnic", "Rajshahi", "esi.polytech.gov.bd"],
];

function slugify(name) {
  return name
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/['’.,()]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 56)
    .replace(/-+$/g, "");
}

function normalizeUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;
  return /^https?:\/\//i.test(s) ? s : `https://${s}`;
}

function loadEnv() {
  const envPath = path.resolve(process.cwd(), ".env");
  const raw = fs.readFileSync(envPath, "utf8");
  const out = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const idx = trimmed.indexOf("=");
    if (idx === -1) continue;
    const k = trimmed.slice(0, idx).trim();
    const v = trimmed.slice(idx + 1).trim().replace(/^["']|["']$/g, "");
    out[k] = v;
  }
  return out;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function listAllAuthUsersByEmail(sb) {
  const byEmail = new Map();
  let page = 1;
  while (true) {
    const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const users = data?.users ?? [];
    for (const u of users) {
      if (u.email) byEmail.set(u.email.toLowerCase(), u);
    }
    if (users.length < 1000) break;
    page += 1;
  }
  return byEmail;
}

async function ensureStaffAccount(sb, existingByEmail, { email, password, fullName, role, institutionId }) {
  const key = email.toLowerCase();
  let userId = existingByEmail.get(key)?.id ?? null;
  let created = false;

  if (!userId) {
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const { data, error } = await sb.auth.admin.createUser({
        email: key,
        password,
        email_confirm: true,
        user_metadata: {
          full_name: fullName,
          role,
          institution_id: institutionId,
        },
      });
      if (!error && data?.user?.id) {
        userId = data.user.id;
        existingByEmail.set(key, data.user);
        created = true;
        break;
      }
      if (error?.message?.toLowerCase().includes("already")) {
        // Race or already exists; look up once
        const { data: listData } = await sb.auth.admin.listUsers({ page: 1, perPage: 1000 });
        const found = (listData?.users ?? []).find((u) => u.email?.toLowerCase() === key);
        if (found) {
          userId = found.id;
          existingByEmail.set(key, found);
          break;
        }
      }
      if (attempt < 3) await sleep(500 * attempt);
      else throw new Error(`Auth createUser failed for ${key}: ${error?.message || "unknown"}`);
    }
  } else {
    // Ensure password & metadata match requested convention
    await sb.auth.admin.updateUserById(userId, {
      password,
      email_confirm: true,
      user_metadata: {
        full_name: fullName,
        role,
        institution_id: institutionId,
      },
    });
  }

  const username = key.split("@")[0];
  const { error: profErr } = await sb.from("profiles").upsert(
    {
      id: userId,
      username,
      full_name: fullName,
      role,
      institution_id: institutionId,
      admission_status: "approved",
      onboarding_completed: true,
    },
    { onConflict: "id" },
  );
  if (profErr) {
    throw new Error(`Profile upsert failed for ${key}: ${profErr.message}`);
  }

  return { userId, created };
}

async function main() {
  const reportArg = process.argv.find((a) => a.startsWith("--report="));
  const reportPath = reportArg ? reportArg.slice("--report=".length) : null;

  const env = loadEnv();
  const url = env.VITE_SUPABASE_URL || env.SUPABASE_URL;
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error("Missing VITE_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env");
  }

  const sb = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // Build deduplicated institution records
  const usedIds = new Set(["dhaka-city-college"]);
  const institutions = RAW_DIRECTORY.map(([name, type, location, website]) => {
    let id = EXISTING_ID_BY_NAME.get(name) ?? slugify(name);
    if (usedIds.has(id)) {
      let n = 2;
      while (usedIds.has(`${id}-${n}`)) n += 1;
      id = `${id}-${n}`;
    }
    usedIds.add(id);
    return {
      id,
      name,
      type,
      location,
      website_url: normalizeUrl(website),
      is_verified: true,
      is_active: true,
      adminEmail: `${id}-admin@neocash.ai`,
      headEmail: `${id}-head@neocash.ai`,
      password: name.length > 72 ? "BAIUST Cumilla" : name,
    };
  });

  console.log(`Prepared ${institutions.length} institutions (excluding Dhaka City College).`);

  // Step 1: Upsert all 206 institutions in chunks of 50
  for (let i = 0; i < institutions.length; i += 50) {
    const chunk = institutions.slice(i, i + 50).map((inst) => ({
      id: inst.id,
      name: inst.name,
      type: inst.type,
      location: inst.location,
      website_url: inst.website_url,
      is_verified: true,
      is_active: true,
    }));
    const { error } = await sb.from("institutions").upsert(chunk, { onConflict: "id" });
    if (error) throw new Error(`Institution upsert batch ${i} failed: ${error.message}`);
  }
  console.log(`Upserted ${institutions.length} institutions into public.institutions.`);

  // Step 2: Load existing auth users once to stay fast & idempotent
  const existingByEmail = await listAllAuthUsersByEmail(sb);
  console.log(`Loaded ${existingByEmail.size} existing auth user(s).`);

  // Step 3: Provision Admin + Head accounts with controlled concurrency (5 institutions at a time)
  let createdCount = 0;
  let updatedCount = 0;
  let errorCount = 0;
  const errors = [];

  const CONCURRENCY = 5;
  for (let i = 0; i < institutions.length; i += CONCURRENCY) {
    const batch = institutions.slice(i, i + CONCURRENCY);
    await Promise.all(
      batch.map(async (inst) => {
        try {
          const r1 = await ensureStaffAccount(sb, existingByEmail, {
            email: inst.adminEmail,
            password: inst.password,
            fullName: `${inst.name} Admin`,
            role: "admin",
            institutionId: inst.id,
          });
          if (r1.created) createdCount += 1;
          else updatedCount += 1;

          const r2 = await ensureStaffAccount(sb, existingByEmail, {
            email: inst.headEmail,
            password: inst.password,
            fullName: `${inst.name} Head`,
            role: "head",
            institutionId: inst.id,
          });
          if (r2.created) createdCount += 1;
          else updatedCount += 1;
        } catch (err) {
          errorCount += 1;
          errors.push({ id: inst.id, error: err instanceof Error ? err.message : String(err) });
        }
      }),
    );

    if ((i + CONCURRENCY) % 50 === 0 || i + CONCURRENCY >= institutions.length) {
      console.log(
        `Progress: ${Math.min(i + CONCURRENCY, institutions.length)}/${institutions.length} institutions (created=${createdCount}, updated=${updatedCount}, errors=${errorCount})`,
      );
    }
  }

  // Final DB counts verification
  const { count: activeInstCount } = await sb
    .from("institutions")
    .select("*", { count: "exact", head: true })
    .eq("is_active", true);
  const { count: adminCount } = await sb
    .from("profiles")
    .select("*", { count: "exact", head: true })
    .eq("role", "admin");
  const { count: headCount } = await sb
    .from("profiles")
    .select("*", { count: "exact", head: true })
    .eq("role", "head");

  console.log("FINAL VERIFICATION:", {
    activeInstitutions: activeInstCount,
    totalAdminProfiles: adminCount,
    totalHeadProfiles: headCount,
    createdAuthAccounts: createdCount,
    updatedAuthAccounts: updatedCount,
    errors: errorCount,
  });

  if (errors.length > 0) {
    console.error("Errors encountered:", errors.slice(0, 10));
    process.exitCode = 1;
  }

  if (reportPath) {
    const lines = [
      "# Bangladesh Institutions — Admin & Head Login Directory",
      "",
      `> **Total Newly Provisioned Institutions:** ${institutions.length} (+ Dhaka City College untouched = ${activeInstCount} active)`,
      "> **Password Rule:** Exact Institution Name (case-sensitive) for both Admin and Head.",
      "",
      "| # | Institution Name | Type | District | Admin Email | Head Email | Password |",
      "| --- | --- | --- | --- | --- | --- | --- |",
      ...institutions.map(
        (inst, idx) =>
          `| ${idx + 1} | ${inst.name} | ${inst.type} | ${inst.location} | \`${inst.adminEmail}\` | \`${inst.headEmail}\` | \`${inst.password}\` |`,
      ),
      "",
    ];
    fs.mkdirSync(path.dirname(reportPath), { recursive: true });
    fs.writeFileSync(reportPath, lines.join("\n"), "utf8");
    console.log(`Wrote credentials directory to ${reportPath}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
