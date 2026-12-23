import { createEmptyReport, type ReportData } from './types.js';

/**
 * Generates a realistic Rotaract sample report so new club members can safely
 * explore Live Preview, Design Mode, Smart Pre-Submission Audit, and DOCX export.
 */
export function createSamplePracticeReport(id: string): ReportData {
  const base = createEmptyReport(id, '[Sample] Green Campus Eco-Drive 2026');
  return {
    ...base,
    projectName: 'Green Campus Eco-Drive 2026',
    projectType: 'Club Project',
    clubs: 'Rotaract Club of Edith Cowan University',
    projectDate: '2026-08-18',
    projectInitiatedDate: '2026-07-10',
    venue: 'ECU Campus Courtyard & Surrounding Community Park',
    avenue: 'Community Service',
    secondaryAvenue: 'Environmental Service',

    projectDescription:
      'Green Campus Eco-Drive 2026 brought together Rotaractors, university students, and local environmental volunteers for a full-day sustainability initiative. Participants planted 120 native saplings, audited campus recycling bins, and hosted an interactive zero-waste workshop for first-year students.',
    focusArea1: 'Urban tree-planting and campus biodiversity restoration.',
    focusArea2: 'Practical waste sorting and single-use plastic reduction among university students.',
    focusArea3: 'Strengthening fellowship between new club inductees and partner clubs.',
    overallGoalsAndTakeaways:
      'Achieved 120 planted native saplings with a 6-month watering roster, diverted 85 kg of recyclable plastic/paper from landfill, and onboarded 14 new student volunteers into upcoming club initiatives.',

    objective1: 'Plant at least 100 native saplings across campus green zones.',
    howObjective1Met:
      'Partnered with the campus grounds team to prepare 120 planting plots and coordinated 4 volunteer teams to complete planting and mulching before noon.',
    objective2: 'Educate at least 50 students on practical waste segregation and eco-friendly habits.',
    howObjective2Met:
      'Delivered a 45-minute hands-on zero-waste workshop with 64 attendees and distributed reusable tote kits.',
    objective3: 'Foster cross-club fellowship with neighboring Rotaract clubs.',
    howObjective3Met:
      'Invited two neighboring clubs and hosted a collaborative lunch & reflection session after the clean-up.',

    sdgSelections: {
      12: '12.2: Achieve sustainable management and efficient use of natural resources',
      13: '13.1: Strengthen resilience and adaptive capacity to climate-related hazards',
      15: '15.1: Ensure conservation, restoration, and sustainable use of terrestrial and inland freshwater ecosystems',
    },
    rotaryFocusAreas: [
      'Supporting the Environment',
      'Basic Education and Literacy',
      'Economic and Community Development',
    ],
    otherGoals: 'Aligned with District Environmental Sustainability Challenge 2026–27.',

    chairs: ['Amaya Perera', 'Kasun Silva', ''],
    committee: [
      { id: 'sc_1', name: 'Amaya Perera', role: 'Project Co-Chair', volunteerHours: '14' },
      { id: 'sc_2', name: 'Kasun Silva', role: 'Project Co-Chair & Logistics', volunteerHours: '12' },
      { id: 'sc_3', name: 'Nimal Fernando', role: 'PR & Social Media Lead', volunteerHours: '9' },
      { id: 'sc_4', name: 'Dinithi Jayawardena', role: 'Treasurer & Sponsorships', volunteerHours: '8' },
      { id: 'sc_5', name: 'Tharindu Bandara', role: 'Volunteer Coordinator', volunteerHours: '10' },
    ],
    rotaractAttendance: [
      { id: 'sra_1', clubName: 'Rotaract Club of Edith Cowan University', count: '38' },
      { id: 'sra_2', clubName: 'Rotaract Club of Colombo Uptown', count: '12' },
      { id: 'sra_3', clubName: 'Rotaract Club of Moratuwa', count: '9' },
    ],
    dscAttendance: '3',
    otherAttendance: [
      { id: 'soa_1', clubName: 'ECU Sustainability Society', count: '16' },
      { id: 'soa_2', clubName: 'Local Community Volunteers', count: '8' },
    ],

    incomes: [
      { id: 'sinc_1', what: 'Club Treasury Seed Allocation', date: '2026-07-25', amount: '25000' },
      { id: 'sinc_2', what: 'EcoGreen Nursery Sponsorship', date: '2026-08-05', amount: '35000' },
      { id: 'sinc_3', what: 'Reusable Tote Bag Fundraiser', date: '2026-08-12', amount: '18500' },
    ],
    expenses: [
      { id: 'sexp_1', what: '120 Native Saplings & Compost Bags', date: '2026-08-15', amount: '36000' },
      { id: 'sexp_2', what: 'Gardening Gloves, Tools & Signage', date: '2026-08-16', amount: '14500' },
      { id: 'sexp_3', what: 'Volunteer Refreshments & Drinking Water', date: '2026-08-18', amount: '18200' },
      { id: 'sexp_4', what: 'Eco-Friendly Certificates & Workshop Supplies', date: '2026-08-17', amount: '6800' },
    ],

    projectPlanning:
      'Planning kicked off 5 weeks ahead with site surveys alongside university facilities staff. Weekly committee check-ins tracked sapling procurement, volunteer sign-ups, safety briefing checklists, and rain-contingency tents. On event day, teams rotated through registration (8:00 AM), sapling planting (8:45 AM), campus clean-up (10:45 AM), and the zero-waste workshop (12:15 PM).',
    prPlanTimeline: [
      '2026-07-28 — Teaser poster and countdown reel launched on Instagram and LinkedIn.',
      '2026-08-04 — Volunteer registration flyer shared across university WhatsApp groups and partner clubs.',
      '2026-08-14 — "What to Bring" eco-checklist carousel posted 4 days prior.',
      '2026-08-18 — Live Instagram Stories covering planting milestones and workshop highlights.',
      '2026-08-21 — Post-event impact infographic and thank-you video published across all channels.',
    ],
    prLinks: [
      {
        id: 'spr_1',
        url: 'https://instagram.com/p/green-campus-teaser',
        phase: 'Pre PR',
        paid: 'NO',
      },
      {
        id: 'spr_2',
        url: 'https://facebook.com/rac.ecu/posts/eco-drive-live',
        phase: 'PR During Event',
        paid: 'NO',
      },
      {
        id: 'spr_3',
        url: 'https://linkedin.com/posts/rac-ecu-eco-drive-recap',
        phase: 'Post PR',
        paid: 'NO',
      },
    ],

    beneficiaries: [
      'Edith Cowan University Student Community (1,200+ campus users)',
      'Local Neighborhood Residents & Park Visitors',
    ],
    partners: [
      'ECU Sustainability Society',
      'EcoGreen Native Plant Nursery',
      'Rotaract Club of Colombo Uptown',
    ],

    shortTermOutcomes:
      'Planted 120 native saplings, collected and sorted 85 kg of recyclables, and engaged 86 total participants across 3 Rotaract clubs and community partners.',
    longTermOutcomes:
      'Established a recurring monthly campus green-maintenance roster and permanent color-coded recycling signage across 6 student common areas.',
    scopeForImprovement:
      'Start volunteer check-in 15 minutes earlier to beat mid-morning heat, and pre-label sapling species cards so participants learn about native flora as they plant.',

    annualSummary: {
      keepInstructions: false,
      chairsOverride: null,
      totalParticipantsOverride: null,
      totalVolunteerHoursOverride: null,
      sdgsMetOverride: null,
      shortDescription:
        'Green Campus Eco-Drive 2026 united 86 volunteers from 3 Rotaract clubs and campus partners to plant 120 native saplings, divert 85 kg of recyclables, and host a student zero-waste workshop.',
    },
  };
}
