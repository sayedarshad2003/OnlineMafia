import React from 'react';
import { Shield, Sword, HeartPulse, Flame, Lock, Video, Database, Cpu, Search } from 'lucide-react';

export const CodexAndRulesView: React.FC = () => {
  return (
    <div className="space-y-8">
      <div className="bg-[#12141C] border border-[#262936] rounded-xl p-6 space-y-2">
        <div className="text-xs text-[#C8A45D] font-semibold">
          01. The Covenant Codex & Game Rules
        </div>
        <h2 className="text-2xl font-display font-semibold text-[#F4E7C5]">
          Characters, Secret Night Turns & Winning Conditions
        </h2>
        <p className="text-sm text-[#B5B0A4] max-w-3xl leading-relaxed">
          Covenant of Shadows recreates the traditional social deduction party game with an
          authoritative server-side God moderator, private Killer team coordination, Healer night
          protection, Detective secret investigations, and encrypted WebRTC video chambers.
        </p>
      </div>

      {/* 5 Game Characters */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-[#12141C] border border-[#262936] rounded-xl p-5 space-y-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#C8A45D]">
            <Shield className="w-4 h-4" />
            <span>A. God (Computer Moderator)</span>
          </div>
          <p className="text-xs text-[#9A968C] leading-relaxed">
            Automated computer arbiter managing the 16-phase game lifecycle, timers, secret role
            assignment, night action resolution, voting ties, and winner detection.
          </p>
        </div>

        <div className="bg-[#12141C] border border-[#262936] rounded-xl p-5 space-y-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#E5989B]">
            <Sword className="w-4 h-4" />
            <span>B. Killer Team</span>
          </div>
          <p className="text-xs text-[#9A968C] leading-relaxed">
            Killers know each other’s identities, awaken during the Killer Turn, coordinate in a
            private channel, and collectively select one victim per night.
          </p>
        </div>

        <div className="bg-[#12141C] border border-[#262936] rounded-xl p-5 space-y-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#8CE0B0]">
            <HeartPulse className="w-4 h-4" />
            <span>C. Healer (Good Team)</span>
          </div>
          <p className="text-xs text-[#9A968C] leading-relaxed">
            Awakens after the Killers each night to protect one living player. Cannot protect
            themselves, but may protect the same player on consecutive nights.
          </p>
        </div>

        <div className="bg-[#12141C] border border-[#262936] rounded-xl p-5 space-y-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#64B5F6]">
            <Search className="w-4 h-4" />
            <span>D. Detective (Good Team)</span>
          </div>
          <p className="text-xs text-[#9A968C] leading-relaxed">
            Awakens after the Healer each night to investigate one living player. Receives a private
            result from God: KILLER or NOT_KILLER. Results are never broadcast.
          </p>
        </div>

        <div className="bg-[#12141C] border border-[#262936] rounded-xl p-5 space-y-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#ECE8DF]">
            <Flame className="w-4 h-4 text-[#C8A45D]" />
            <span>E. Villagers (Good Team)</span>
          </div>
          <p className="text-xs text-[#9A968C] leading-relaxed">
            Have no special night abilities. Participate in daytime discussions and cast trial
            ballots to eliminate suspected Killers. Win when all Killers are eliminated.
          </p>
        </div>
      </div>

      {/* 16-Step Deterministic Lifecycle & Communication Matrix */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-[#12141C] border border-[#262936] rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#F4E7C5]">
            <Cpu className="w-4 h-4 text-[#C8A45D]" />
            <span>02. Deterministic 16-Phase Game Lifecycle</span>
          </div>
          <ol className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-[#B5B0A4] font-mono-tabular">
            <li>01 · Waiting Lobby</li>
            <li>02 · Player Ready Check</li>
            <li>03 · Game Start</li>
            <li>04 · Secret Role Assignment</li>
            <li>05 · Night Announcement</li>
            <li>06 · Killer Turn</li>
            <li>07 · Healer Turn</li>
            <li>08 · Detective Turn</li>
            <li>09 · Night Action Resolution</li>
            <li>10 · Morning Announcement</li>
            <li>11 · Daytime Discussion</li>
            <li>12 · Voting (Hidden Tallies)</li>
            <li>13 · Tie Resolution (Revote)</li>
            <li>14 · Elimination (Role Sealed)</li>
            <li>15 · Winner Detection</li>
            <li>16 · Game Finished (Role Reveal)</li>
          </ol>
        </div>

        <div className="bg-[#12141C] border border-[#262936] rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#F4E7C5]">
            <Lock className="w-4 h-4 text-[#C8A45D]" />
            <span>03. Channel Isolation & WebRTC Privacy Rules</span>
          </div>
          <div className="space-y-2.5 text-xs text-[#B5B0A4]">
            <p>
              <strong className="text-[#ECE8DF]">Public Daytime Channel:</strong> Living players
              can speak in public text chat and join the encrypted WebRTC Video Room during
              Daytime Discussion and Voting. Automatically disabled at night.
            </p>
            <p>
              <strong className="text-[#ECE8DF]">Killer Private Channel:</strong> Accessible
              strictly to living Killers. Villagers, Healer, and eliminated Killers never receive
              Killer messages or WebRTC signals.
            </p>
            <p>
              <strong className="text-[#ECE8DF]">Spectator Channel:</strong> Eliminated players
              move immediately to Spectator mode. Their active camera, microphone, public chat, and
              voting permissions are revoked server-side.
            </p>
          </div>
        </div>
      </div>

      {/* Relational Database Tables */}
      <div className="bg-[#12141C] border border-[#262936] rounded-xl p-6 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#F4E7C5]">
          <Database className="w-4 h-4 text-[#C8A45D]" />
          <span>04. Authoritative Relational Schema (9 Normalized Tables)</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs text-[#9A968C]">
          <div>
            <span className="text-[#ECE8DF] font-medium">Users & Rooms:</span>{' '}
            <span className="font-mono-tabular">users, game_rooms, game_players</span>
          </div>
          <div>
            <span className="text-[#ECE8DF] font-medium">Secret Roles & Actions:</span>{' '}
            <span className="font-mono-tabular">player_roles, game_actions, game_votes</span>
          </div>
          <div>
            <span className="text-[#ECE8DF] font-medium">Audit & Chronicles:</span>{' '}
            <span className="font-mono-tabular">game_messages, game_events, game_history</span>
          </div>
        </div>
      </div>
    </div>
  );
};
