import type { SparringFormat } from '@/lib/ai/schemas/sparring';

// A number always identifies the same motion. Append new entries without reordering.
// Keep the wording here so the landing page need not download the full generator bank.
export const MOTIONS_UPDATED = '2026-12-26';

export type DailyMotionFormat = 'pf' | 'ld' | 'school';

interface ScheduledDay {
  /** The practice motion's id, its permalink in the motion generator (`?m=`). */
  motionId: string;
  house: string;
  resolved: string;
  format: DailyMotionFormat;
  clash: string;
  pro: string;
  con: string;
  ballot: string;
}

const SCHEDULE: readonly ScheduledDay[] = [
  {
    motionId: 'edu-006',
    house: 'This House would make students lock their phones in sealed pouches for the whole school day',
    resolved: 'Resolved: Students should be required to lock their phones in sealed pouches for the whole school day.',
    format: 'pf',
    clash: 'Would locking phones away help students focus more than a classroom-only rule?',
    pro: 'One rule for the whole day could save teachers from settling the same dispute every lesson.',
    con: 'A student who needs to arrange a ride home might lose phone access even during lunch.',
    ballot: 'How would a student contact home in an emergency? Compare the two rules with that safeguard in place.',
  },
  {
    motionId: 'eth-003',
    house: 'This House believes that it is sometimes right to break a promise',
    resolved: 'Resolved: It is sometimes right to break a promise.',
    format: 'ld',
    clash: 'When does protecting someone matter more than keeping your word?',
    pro: 'Breaking a promise to keep a dangerous secret could prevent serious harm.',
    con: 'If I can release myself from a promise whenever I think I know best, how can you rely on it?',
    ballot: 'Imagine a friend asks you to keep a secret that puts them at risk. What exactly did you promise?',
  },
  {
    motionId: 'soc-009',
    house: 'This House would require social media platforms to switch off infinite scrolling by default',
    resolved: 'Resolved: Social media platforms should switch off infinite scrolling by default.',
    format: 'school',
    clash: 'Would people spend less time scrolling if they had to choose to keep going?',
    pro: 'A pause at the bottom of the page gives someone a moment to decide whether to stop.',
    con: 'Someone who wants an endless feed could turn it back on immediately.',
    ballot: 'What would you measure a month later to see whether the default still mattered?',
  },
  {
    motionId: 'health-002',
    house: 'This House would start the school day no earlier than 9:30 to let teenagers sleep',
    resolved: 'Resolved: The school day should start no earlier than 9:30 to let teenagers sleep.',
    format: 'pf',
    clash: 'Would a later start give teenagers more sleep?',
    pro: 'A later bus could let a student sleep longer without changing bedtime.',
    con: 'A later finish might push a job or sports practice into the evening and delay bedtime too.',
    ballot: 'Compare total sleep on school nights. What else would need to stay the same?',
  },
  {
    motionId: 'tech-003',
    house: 'This House believes that AI chatbots should always tell people they are not human',
    resolved: 'Resolved: AI chatbots ought to always tell people that they are not human.',
    format: 'ld',
    clash: 'When does a person need to know they are talking to a machine?',
    pro: 'Someone sharing a private worry deserves to know who will hear it before they start.',
    con: 'An extra notice on a clearly labelled chatbot may just get in the way.',
    ballot: 'Would the same rule make sense for ordering lunch and asking for counselling?',
  },
  {
    motionId: 'env-002',
    house: 'This House would close the streets outside schools to cars at drop-off and pick-up times',
    resolved: 'Resolved: Streets outside schools should be closed to cars at drop-off and pick-up times.',
    format: 'school',
    clash: 'Would a car-free school entrance make the whole journey safer?',
    pro: 'Keeping cars away from the gate could give children a clear path to cross.',
    con: 'If parents stop around the corner, children might have to cross a busier road there.',
    ballot: 'Draw the route from the new drop-off point to the gate. Where is the biggest risk now?',
  },
  {
    motionId: 'pol-009',
    house: 'This House would make voting compulsory',
    resolved: 'Resolved: Voting should be compulsory.',
    format: 'pf',
    clash: 'Is a more representative vote worth making participation compulsory?',
    pro: 'Candidates would have a reason to listen to people they expect to stay home today.',
    con: 'Choosing to stay away can itself be a political statement.',
    ballot: 'Would allowing a blank ballot answer the objection about freedom?',
  },
  {
    motionId: 'just-003',
    house: 'This House believes that prisons should focus on helping prisoners change rather than on punishment',
    resolved: 'Resolved: Prisons ought to focus on helping prisoners change rather than on punishment.',
    format: 'ld',
    clash: 'What should a prison sentence achieve?',
    pro: 'Helping someone find work after release could protect people from future harm.',
    con: 'A sentence should reflect the harm done even if the person is unlikely to offend again.',
    ballot: 'Imagine two people caused the same harm but have different chances of doing it again. Should their sentences differ?',
  },
  {
    motionId: 'edu-009',
    house: 'This House would replace letter grades with written feedback for all students under 16',
    resolved: 'Resolved: Schools should replace letter grades with written feedback for all students under 16.',
    format: 'school',
    clash: 'Would students use comments more if there were no grade to check first?',
    pro: 'Specific feedback gives a student a next step for the next draft.',
    con: 'A family might struggle to spot falling performance across a term of vague comments.',
    ballot: 'Ask each side to show what a teacher could return to a class of thirty by Friday.',
  },
  {
    motionId: 'tech-009',
    house: 'This House would require all AI-generated images to carry a visible label',
    resolved: 'Resolved: All AI-generated images should carry a visible label.',
    format: 'pf',
    clash: 'Would labelling AI images change what people believe?',
    pro: 'A visible warning could make someone pause before sharing an invented scene.',
    con: 'Someone could crop out a label, leaving viewers too confident in an unmarked picture.',
    ballot: 'What happens when an image is copied, cropped and shared again?',
  },
  {
    motionId: 'econ-011',
    house: 'This House believes that inheritance is unfair',
    resolved: 'Resolved: Inheritance is unfair.',
    format: 'ld',
    clash: 'Whose choice matters more, the person giving wealth or the person receiving it?',
    pro: 'Two equally hardworking students could start adult life with vastly different options through luck alone.',
    con: 'Someone who earned a home should be able to leave it to their children.',
    ballot: 'Would your principle apply equally to a family home and a billion-dollar fortune?',
  },
  {
    motionId: 'sport-010',
    house: 'This House would ban heading the ball in youth soccer',
    resolved: 'Resolved: Heading the ball should be banned in youth soccer.',
    format: 'school',
    clash: 'Should young players wait to learn heading?',
    pro: 'A coach could teach passing and positioning without exposing children to repeated head impacts.',
    con: 'Players might face their first header in a faster game without having practised the technique.',
    ballot: 'Compare a ban with supervised drills. What safety evidence would change your mind?',
  },
  {
    motionId: 'health-009',
    house: 'This House would make organ donation opt-out rather than opt-in',
    resolved: 'Resolved: Organ donation should be opt-out rather than opt-in.',
    format: 'pf',
    clash: 'How should the system treat someone who never records a choice?',
    pro: 'An opt-out rule could include willing donors who never get around to registering.',
    con: 'Silence could mean someone never heard about the rule or could not access the form.',
    ballot: 'Which side better protects a person who has trouble understanding the notice?',
  },
  {
    motionId: 'just-011',
    house: 'This House believes that the media should not name people accused of crimes until they are convicted',
    resolved: 'Resolved: The media ought not to name people accused of crimes until they are convicted.',
    format: 'ld',
    clash: 'Can reporting an accusation serve the public without naming the accused?',
    pro: 'A headline linking a person to a crime could follow them long after an acquittal.',
    con: 'Naming a suspect could help witnesses recognise an incident and come forward.',
    ballot: 'What could a reporter publish that would help witnesses while limiting unfair harm?',
  },
  {
    motionId: 'soc-001',
    house: 'This House would ban children under 14 from having social media accounts',
    resolved: 'Resolved: Children under 14 should be banned from having social media accounts.',
    format: 'school',
    clash: 'Would an age limit make children safer online?',
    pro: 'A clear rule could help families resist pressure to join a platform because classmates use it.',
    con: 'A child who lies about their age could lose the protections offered to younger accounts.',
    ballot: 'How could a platform verify age without collecting sensitive information from every user?',
  },
  {
    motionId: 'econ-009',
    house: 'This House would introduce a four-day working week with no cut in pay',
    resolved: 'Resolved: Employers should introduce a four-day working week with no cut in pay.',
    format: 'pf',
    clash: 'Can a team finish the same work in four days?',
    pro: 'Cutting unnecessary meetings could free enough hours to keep output steady.',
    con: 'A shop that stays open five days might need extra staff to cover the same hours.',
    ballot: 'Compare a design studio and a hospital ward. Which argument works in both?',
  },
  {
    motionId: 'tech-017',
    house: 'This House believes that AI should never be used to grade student essays',
    resolved: 'Resolved: AI ought never to be used to grade student essays.',
    format: 'ld',
    clash: 'Who should be responsible for judging an essay?',
    pro: 'If a score depends on patterns a machine rewards, a student might avoid an original approach.',
    con: 'A teacher could use an automated second opinion to spot inconsistent marking and still decide the grade.',
    ballot: 'Does the word “never” cover a second opinion as well as a final grade?',
  },
  {
    motionId: 'env-010',
    house: 'This House would ban flights on routes where the same trip takes under five hours by train',
    resolved: 'Resolved: Flights should be banned on routes where the same trip takes under five hours by train.',
    format: 'school',
    clash: 'When is a train a practical substitute for a flight?',
    pro: 'If travellers switch to a lower-emission train, a busy route could cut its climate cost.',
    con: 'A family might be unable to afford the train or reach the station for an early departure.',
    ballot: 'Compare the cost, travel time and emissions for the same door-to-door journey.',
  },
  {
    motionId: 'pol-001',
    house: 'This House would let 16-year-olds vote in local elections but not national ones',
    resolved: 'Resolved: Sixteen-year-olds should be able to vote in local elections but not national ones.',
    format: 'pf',
    clash: 'Why should voting age depend on the election?',
    pro: 'A voice in local transport decisions could give teenagers a direct say in how they get to school.',
    con: 'If a teenager can judge local candidates, why deny them a vote on national education policy?',
    ballot: 'What difference between the two decisions justifies a different age limit?',
  },
  {
    motionId: 'eth-011',
    house: 'This House believes that people have a moral duty to give a tenth of their income to effective charities',
    resolved: 'Resolved: People have a moral duty to give a tenth of their income to effective charities.',
    format: 'ld',
    clash: 'Can a duty to help others require a fixed share of income?',
    pro: 'A clear target makes it harder to put off helping when a donation could prevent harm.',
    con: 'Giving up a tenth might cost one household a holiday and another household rent.',
    ballot: 'Can your rule cover a family already struggling to meet basic needs?',
  },
  {
    motionId: 'cult-009',
    house: 'This House would return cultural artifacts in museums to the countries they were taken from',
    resolved: 'Resolved: Museums should return cultural artifacts to the countries they were taken from.',
    format: 'school',
    clash: 'Who should decide where an object belongs?',
    pro: 'Returning an object taken by force could restore a community’s control over its own history.',
    con: 'The country asking for its return may have different interests from the community that made it.',
    ballot: 'What would you do if the community and its national government disagreed?',
  },
  {
    motionId: 'tech-010',
    house: 'This House would ban shops from using facial recognition to identify customers',
    resolved: 'Resolved: Shops should be banned from using facial recognition to identify customers.',
    format: 'pf',
    clash: 'Is identifying every shopper a fair way to protect staff?',
    pro: 'An innocent customer could be stopped because a camera matched them to the wrong person.',
    con: 'An early warning about someone who threatened staff could give workers time to get help.',
    ballot: 'Who can challenge a mistaken match, and how quickly could the harm be put right?',
  },
  {
    motionId: 'pol-016',
    house: 'This House believes that politicians should vote according to their conscience rather than what their voters want',
    resolved: 'Resolved: Politicians ought to vote according to their conscience rather than what their voters want.',
    format: 'ld',
    clash: 'What should a representative do when voters demand a decision they believe is wrong?',
    pro: 'Acting on conscience could protect a small minority from an unpopular decision.',
    con: 'Ignoring a clear election promise can leave voters with no say until the next election.',
    ballot: 'Should the answer change if new evidence arrives after the election?',
  },
  {
    motionId: 'econ-016',
    house: 'This House would give every citizen a lump sum of money on their 18th birthday',
    resolved: 'Resolved: Every citizen should receive a lump sum of money on their 18th birthday.',
    format: 'school',
    clash: 'Would a cash payment at eighteen widen young adults’ choices?',
    pro: 'A deposit or training fee could become affordable to someone without family savings.',
    con: 'A family in debt might need the money immediately, leaving little for the young person.',
    ballot: 'Compare unrestricted cash with a training grant of the same value.',
  },
  {
    motionId: 'health-010',
    house: 'This House would ban advertising of junk food anywhere children are likely to see it',
    resolved: 'Resolved: Junk food advertising should be banned anywhere children are likely to see it.',
    format: 'pf',
    clash: 'Would restricting adverts change what children eat?',
    pro: 'Fewer reminders to ask for a snack could change what ends up in the shopping basket.',
    con: 'If price determines what a family buys, a different advert might only change the brand.',
    ballot: 'What evidence would distinguish a change in brand from a change in diet?',
  },
  {
    motionId: 'eth-016',
    house: 'This House believes that a good intention can excuse a bad outcome',
    resolved: 'Resolved: A good intention can excuse a bad outcome.',
    format: 'ld',
    clash: 'How much blame should depend on what someone meant to do?',
    pro: 'Two people who take the same care should not be judged differently just because one was unlucky.',
    con: 'Good intentions can coexist with ignoring an obvious risk to someone else.',
    ballot: 'Could someone deserve less blame and still owe the person they hurt compensation?',
  },
  {
    motionId: 'edu-015',
    house: 'This House would pay students a small weekly sum for full attendance',
    resolved: 'Resolved: Schools should pay students a small weekly sum for full attendance.',
    format: 'school',
    clash: 'Would paying for attendance build a lasting habit?',
    pro: 'A weekly payment could cover bus fares that make getting to school difficult.',
    con: 'A student might come to school sick because missing one day costs the whole payment.',
    ballot: 'What happens to attendance after the payments end?',
  },
  {
    motionId: 'just-002',
    house: 'This House would require police officers to wear body cameras at all times on duty',
    resolved: 'Resolved: Police officers should wear body cameras at all times on duty.',
    format: 'pf',
    clash: 'When does recording a police encounter do more harm than good?',
    pro: 'A continuous record could help someone challenge an inaccurate account of a stop.',
    con: 'A witness might be afraid to speak if a sensitive conversation is recorded.',
    ballot: 'Should an officer be able to turn off the camera at a victim’s request? Who checks that decision?',
  },
  {
    motionId: 'intl-011',
    house: 'This House believes that foreign aid should come with conditions on how it is spent',
    resolved: 'Resolved: Foreign aid ought to come with conditions on how it is spent.',
    format: 'ld',
    clash: 'Who should decide how aid money is spent?',
    pro: 'Clear spending conditions could help donors check that promised supplies reach a clinic.',
    con: 'A clinic might need fuel for a generator more urgently than the equipment the donor chose.',
    ballot: 'Who could change the spending plan if a new emergency arose?',
  },
  {
    motionId: 'edu-013',
    house: 'This House, as a selective university, would admit students by lottery from among all qualified applicants',
    resolved: 'Resolved: Selective universities should admit students by lottery from among all qualified applicants.',
    format: 'school',
    clash: 'What should decide between two qualified applicants?',
    pro: 'A lottery gives eligible applicants an equal chance even if some can afford expensive coaching.',
    con: 'A lottery could overlook extra effort by an applicant who achieved more with fewer resources.',
    ballot: 'Who sets the qualifying threshold? Test whether moving it changes which system looks fairer.',
  },
];

export const dailyMotions = SCHEDULE.map((day, index) => ({
  ...day,
  number: index + 1,
  wording: day.format === 'school' ? day.house : day.resolved,
}));

export type DailyMotion = (typeof dailyMotions)[number];

/** Rotate at midnight UTC. The entire numbered archive stays available between builds. */
export function todaysMotion(now = Date.now()): DailyMotion {
  const utcDay = Math.floor(now / 86_400_000);
  return dailyMotions[utcDay % dailyMotions.length];
}

export const FORMAT_NAMES: Record<DailyMotionFormat, string> = { pf: 'Public Forum', ld: 'Lincoln-Douglas', school: 'School 4-6-6-3' };

/** The Sparring format that runs each day's format against the AI opponent. */
export const SPARRING_FORMATS: Record<DailyMotionFormat, SparringFormat> = { pf: 'pf', ld: 'ld', school: 'standard' };
