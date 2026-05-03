export interface Mission {
  name: string;
  status: "active" | "completed" | "lost" | "planned";
  launch_date: string;
  agency: string;
  description: string;
}

export const missions: Mission[] = [
  {
    name: "Apollo 11",
    status: "completed",
    launch_date: "1969-07-16",
    agency: "NASA",
    description: "First crewed mission to land on the Moon. Crew: Armstrong, Aldrin, Collins.",
  },
  {
    name: "Voyager 1",
    status: "active",
    launch_date: "1977-09-05",
    agency: "NASA",
    description: "Outer-solar-system probe; entered interstellar space in 2012. Currently humanity's most distant spacecraft.",
  },
  {
    name: "Voyager 2",
    status: "active",
    launch_date: "1977-08-20",
    agency: "NASA",
    description: "Only spacecraft to have visited Uranus and Neptune; entered interstellar space in 2018.",
  },
  {
    name: "Hubble Space Telescope",
    status: "active",
    launch_date: "1990-04-24",
    agency: "NASA / ESA",
    description: "Optical/UV/near-IR space telescope in low Earth orbit; serviced by five Shuttle missions.",
  },
  {
    name: "International Space Station",
    status: "active",
    launch_date: "1998-11-20",
    agency: "NASA / Roscosmos / JAXA / ESA / CSA",
    description: "Continuously crewed since November 2000. Modular orbital research laboratory.",
  },
  {
    name: "Curiosity (MSL)",
    status: "active",
    launch_date: "2011-11-26",
    agency: "NASA",
    description: "Car-sized Mars rover exploring Gale Crater since 2012.",
  },
  {
    name: "Perseverance (Mars 2020)",
    status: "active",
    launch_date: "2020-07-30",
    agency: "NASA",
    description: "Mars rover and Ingenuity helicopter platform, landed in Jezero Crater in 2021.",
  },
  {
    name: "James Webb Space Telescope",
    status: "active",
    launch_date: "2021-12-25",
    agency: "NASA / ESA / CSA",
    description: "Infrared space telescope at Sun-Earth L2; successor to Hubble for deep-universe observation.",
  },
  {
    name: "DSCOVR / EPIC",
    status: "active",
    launch_date: "2015-02-11",
    agency: "NOAA / NASA",
    description: "Solar wind monitor at L1; EPIC instrument provides full-disk Earth imagery used in step 04 resources.",
  },
  {
    name: "Artemis I",
    status: "completed",
    launch_date: "2022-11-16",
    agency: "NASA",
    description: "Uncrewed lunar test flight of the Space Launch System and Orion capsule.",
  },
];

/** Case-insensitive lookup by full name or substring. Returns the first match. */
export function findMission(query: string): Mission | undefined {
  const q = query.trim().toLowerCase();
  return (
    missions.find((m) => m.name.toLowerCase() === q) ??
    missions.find((m) => m.name.toLowerCase().includes(q))
  );
}

/** Returns up to `limit` mission names matching a partial (for prompt completions). */
export function suggestMissionNames(partial: string, limit = 10): string[] {
  const p = partial.trim().toLowerCase();
  if (p === "") return missions.slice(0, limit).map((m) => m.name);
  return missions
    .filter((m) => m.name.toLowerCase().includes(p))
    .slice(0, limit)
    .map((m) => m.name);
}
