export interface EmergencyProfile {
  firstName: string;
  lastName: string;
  displayName: string;
  sex: string;
  age: number | null;
  profileType?: string;
  bloodType: string;
  allergies: string;
  chronicConditions: string;
  medications: string;
  photoUrl: string | null;
  isVerifiedAdmin?: boolean;
  isDemo?: boolean;
  isMinor?: boolean;
  vulnerabilityStatus?: {
    hasCognitiveImpairment: boolean | null;
    hasWanderingRisk: boolean | null;
    isNonVerbal: boolean | null;
    communicationAssistance: string | null;
  } | null;
  safeReturn?: {
    instructions: string | null;
    locationName?: string | null;
    address?: string | null;
    lat?: number | null;
    lng?: number | null;
    contactName?: string | null;
    contactPhone?: string | null;
  } | null;
  emergencyContacts: {
    fullName: string;
    relationship: string;
    phone: string;
  }[];
  organization?: {
    name: string | null;
    location: string | null;
    department: string | null;
  } | null;
  publicMedicalExtras?: {
    insuranceProvider: string | null;
    preferredHospital: string | null;
    primaryDoctorName: string | null;
    primaryDoctorPhone: string | null;
    emergencyInstructions: string | null;
  };
  contextModules?: {
    minor?: Record<string, unknown> | null;
    elder?: Record<string, unknown> | null;
    specialNeeds?: Record<string, unknown> | null;
    pet?: Record<string, unknown> | null;
    safeReturnItem?: Record<string, unknown> | null;
    work?: Record<string, unknown> | null;
  } | null;
}

