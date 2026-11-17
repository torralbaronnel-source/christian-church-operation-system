import {
  Drama,
  Heart,
  Lightbulb,
  Music2,
  Palette,
  Theater,
  UsersRound,
  Waves,
  Baby,
  type LucideIcon,
} from "lucide-react";

export type MinistryDefinition = {
  id: string;
  name: string;
  description: string;
  icon: LucideIcon;
};

export const ministryDirectory: MinistryDefinition[] = [
  { id: "drama", name: "Drama Department", description: "Drama", icon: Drama },
  { id: "youth", name: "Youth Department", description: "Youth", icon: UsersRound },
  { id: "worship", name: "Music Team (Worship)", description: "Music & Worship", icon: Music2 },
  { id: "production-tech", name: "Production & Tech Team", description: "Production & Tech", icon: Lightbulb },
  { id: "kids", name: "Kids Department", description: "Kids", icon: Baby },
  { id: "mens", name: "Men's Department", description: "Men", icon: UsersRound },
  { id: "womens", name: "Women's Department", description: "Women", icon: Heart },
  { id: "ushering", name: "Ushering & Greeters", description: "Ushering", icon: Waves },
  { id: "dance", name: "Dance Department", description: "Dance", icon: Theater },
  { id: "creatives", name: "Creatives Department", description: "Creatives", icon: Palette },
];

export const defaultMinistryId = ministryDirectory[0]?.id ?? "drama";