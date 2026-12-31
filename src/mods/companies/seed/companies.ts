/**
 * Demo companies (plan C section 7): 40 fictional Philippine businesses. Columns: name, industry,
 * city, province, owner (demo account local part). rep3 (team Cebu) owns the Visayas and Mindanao
 * accounts; rep, rep2 and manager (team NCR) share Luzon. Domain, size and phone are derived.
 */
export const SEED_COMPANY_ROWS = [
  ['Bagong Araw Logistics', 'LOGISTICS', 'Pasig', 'Metro Manila', 'rep'],
  ['Malayang Ani Agri Corp.', 'AGRICULTURE', 'Cabanatuan', 'Nueva Ecija', 'rep2'],
  ['Tanglaw Learning Center', 'EDUCATION', 'Quezon City', 'Metro Manila', 'manager'],
  ['Kalinga Health Partners', 'HEALTHCARE', 'Makati', 'Metro Manila', 'rep'],
  ['Sinag Solar Systems', 'TECHNOLOGY', 'Taguig', 'Metro Manila', 'rep2'],
  ['Bayanihan Builders Inc.', 'CONSTRUCTION', 'Cebu City', 'Cebu', 'rep3'],
  ['Hiraya BPO Solutions', 'BPO', 'Mandaluyong', 'Metro Manila', 'manager'],
  ['Lakbay Freight Services', 'LOGISTICS', 'Davao City', 'Davao del Sur', 'rep3'],
  ['Masagana Foods Corp.', 'FOOD_BEVERAGE', 'Iloilo City', 'Iloilo', 'rep3'],
  ['Tahanan Realty Group', 'REAL_ESTATE', 'Makati', 'Metro Manila', 'rep'],
  ['Dalisay Water Co.', 'MANUFACTURING', 'Santa Rosa', 'Laguna', 'rep2'],
  ['Pinoy Tindahan Retail', 'RETAIL', 'Manila', 'Metro Manila', 'manager'],
  ['Silangan Capital Finance', 'FINANCE', 'Makati', 'Metro Manila', 'rep'],
  ['Bituin Software Labs', 'TECHNOLOGY', 'Cebu City', 'Cebu', 'rep3'],
  ['Mabuhay Coffee Roasters', 'FOOD_BEVERAGE', 'Baguio', 'Benguet', 'rep2'],
  ['Alon Marine Supply', 'LOGISTICS', 'Batangas City', 'Batangas', 'manager'],
  ['Kawayan Furniture Works', 'MANUFACTURING', 'San Fernando', 'Pampanga', 'rep'],
  ['Liwayway Dental Clinics', 'HEALTHCARE', 'Quezon City', 'Metro Manila', 'rep2'],
  ['Banaag Contact Center', 'BPO', 'Bacolod', 'Negros Occidental', 'rep3'],
  ['Tibay Steel Fabricators', 'CONSTRUCTION', 'Valenzuela', 'Metro Manila', 'manager'],
  ['Gintong Butil Rice Mill', 'AGRICULTURE', 'Ilagan', 'Isabela', 'rep'],
  ['Karunungan Review Center', 'EDUCATION', 'Manila', 'Metro Manila', 'rep2'],
  ['Himig Retail Ventures', 'RETAIL', 'Cagayan de Oro', 'Misamis Oriental', 'rep3'],
  ['Paraluman Properties', 'REAL_ESTATE', 'Lapu-Lapu City', 'Cebu', 'rep3'],
  ['Agos Microfinance', 'FINANCE', 'Tacloban', 'Leyte', 'rep3'],
  ['Dagitab Electronics', 'MANUFACTURING', 'Dasmariñas', 'Cavite', 'manager'],
  ['Ugnay Cloud Services', 'TECHNOLOGY', 'Taguig', 'Metro Manila', 'rep'],
  ['Sampaguita Bakeshop Chain', 'FOOD_BEVERAGE', 'Quezon City', 'Metro Manila', 'rep2'],
  ['Lunas Pharmacy Network', 'HEALTHCARE', 'Davao City', 'Davao del Sur', 'rep3'],
  ['Sulong Trucking', 'LOGISTICS', 'Calamba', 'Laguna', 'manager'],
  ['Habi Textiles', 'MANUFACTURING', 'Iloilo City', 'Iloilo', 'rep3'],
  ['Likha Design Studio', 'TECHNOLOGY', 'Pasig', 'Metro Manila', 'rep'],
  ['Tanim Agri Supply', 'AGRICULTURE', 'General Santos', 'South Cotabato', 'rep3'],
  ['Diwa Academy', 'EDUCATION', 'Antipolo', 'Rizal', 'rep2'],
  ['Tagumpay Hardware', 'RETAIL', 'Caloocan', 'Metro Manila', 'manager'],
  ['Kubo Homes Development', 'REAL_ESTATE', 'Malolos', 'Bulacan', 'rep'],
  ['Bangko Kabuhayan Rural Bank', 'FINANCE', 'Lipa', 'Batangas', 'rep2'],
  ['Gabay BPO Services', 'BPO', 'Quezon City', 'Metro Manila', 'manager'],
  ['Pugad Hospitality Group', 'FOOD_BEVERAGE', 'Puerto Princesa', 'Palawan', 'rep'],
  ['Mayumi Wellness Spa', 'HEALTHCARE', 'Dumaguete', 'Negros Oriental', 'rep3'],
] as const;

const SIZES = ['S_11_50', 'S_51_200', 'S_1_10', 'S_201_1000', 'S_1000_PLUS'] as const;
const AREA: Record<string, string> = { 'Metro Manila': '2', Cebu: '32', 'Davao del Sur': '82' };
const SUFFIX = /\b(inc|corp|co)\.?$/i;

export interface SeedCompany {
  n: number;
  name: string;
  domain: string;
  industry: (typeof SEED_COMPANY_ROWS)[number][1];
  size: (typeof SIZES)[number];
  city: string;
  province: string;
  phone: string;
  owner: string;
}

/** The 40 rows with derived fields; `n` is 1-based (seedId('companies:<n>')). */
export const SEED_COMPANIES: readonly SeedCompany[] = SEED_COMPANY_ROWS.map((row, i) => {
  const [name, industry, city, province, owner] = row;
  const slug = name
    .replace(SUFFIX, '')
    .replace(/[^A-Za-z]/g, '')
    .toLowerCase();
  const area = AREA[province] ?? '44';
  const local = `${area === '2' ? '8' : ''}${String(8_100_000 + i * 7_919).slice(-7)}`;
  return {
    n: i + 1,
    name,
    domain: `${slug}.com.ph`,
    industry,
    size: SIZES[i % SIZES.length]!,
    city,
    province,
    phone: `+63${area}${local}`,
    owner,
  };
});
