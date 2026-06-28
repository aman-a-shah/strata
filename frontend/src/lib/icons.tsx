import {
  Map as MapIcon,
  Bug,
  Shield,
  ShieldCheck,
  Layers,
  Scissors,
  Package,
  Monitor,
  Compass,
  Boxes,
  type LucideIcon,
} from "lucide-react";

const AGENT_ICONS: Record<string, LucideIcon> = {
  map: MapIcon,
  bug: Bug,
  shield: Shield,
  "shield-check": ShieldCheck,
  layers: Layers,
  scissors: Scissors,
  package: Package,
  monitor: Monitor,
  compass: Compass,
};

export function agentIcon(name: string): LucideIcon {
  return AGENT_ICONS[name] || Boxes;
}
