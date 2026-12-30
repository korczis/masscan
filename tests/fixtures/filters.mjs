// Writes filters.json: what libpcap makes of each expression below, by way of `tcpdump -ddd`. The
// test rust/masscand/tests/bpf.rs runs both programs over the same packets and wants one verdict,
// so this server's compiler is measured against the real one without needing it at test time.
//
//   node tests/fixtures/filters.mjs
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// What libpcap refuses, and a compiler that reads word by word may take.
const refused = [
  'TCP', 'arp 10.0.0.1', 'dst proto 80', 'dst proto tcp', 'ether proto ip', 'ip 10.0.0.1', 'ip dst proto 80',
  'ip dst proto tcp', 'ip proto tcp', 'ip src and dst proto 80', 'ip src and dst proto tcp',
  'ip src or dst proto 80', 'ip src or dst proto tcp', 'ip src proto 80', 'ip src proto tcp', 'ip6 ::1',
  'ip6 dst proto 80', 'ip6 dst proto tcp', 'ip6 proto tcp', 'ip6 src and dst proto 80', 'ip6 src and dst proto tcp',
  'ip6 src or dst proto 80', 'ip6 src or dst proto tcp', 'ip6 src proto 80', 'ip6 src proto tcp', 'port (80 or udp)',
  'port 080', 'proto tcp', 'src and dst proto 80', 'src and dst proto tcp', 'src or dst proto 80',
  'src or dst proto tcp', 'src proto 80', 'src proto tcp',
];
const both = [
  ...refused, 'src port 0120',
  'ip', 'ip6', 'tcp', 'udp', 'icmp', 'icmp6', 'sctp', 'igmp', 'esp', 'ah', 'pim',
  'not ip', 'not (tcp or udp)', 'ip and not tcp', '! icmp && ! icmp6', 'tcp || udp && ip',
  'host 10.0.0.1', 'src host 10.0.0.1', 'dst host 10.0.0.1', 'src or dst host 10.0.0.1', 'src and dst host 10.0.0.1', '10.0.0.1', 'ip host 10.0.0.1', 'ip src 10.0.0.1',
  'host fe80::1', 'src host fe80::1', 'ip6 dst host fe80::2',
  'net 10.0.0.0/8', 'net 10', 'net 10.0', 'src net 10.0.0.0/30', 'dst net 10.0.0.0 mask 255.255.255.0', 'net 0.0.0.0/0', 'net fe80::/10', 'src net fe80::/64', 'ip net 10.0.0.0/30',
  'port 80', 'src port 80', 'dst port 80', 'tcp port 80', 'tcp src port 80', 'udp dst port 53', 'sctp port 80', 'src and dst port 80',
  'portrange 80-443', 'tcp src portrange 1-1024', 'udp portrange 0-65535', 'dst portrange 61000-61015',
  'port 80 or 443', 'tcp dst port 80 or 443 or 8080', 'host 10.0.0.1 or 10.0.0.2 and port 80', 'tcp src port (80 or 443)',
  'proto 6', 'ip proto 17', 'ip proto \\tcp', 'ip6 proto 58', 'proto 47', 'proto \\udp',
  'less 60', 'greater 100', 'len > 60', 'len <= 60', 'len != 54',
  'tcp[13] & 2 != 0', 'tcp[tcpflags] & (tcp-syn|tcp-ack) = (tcp-syn|tcp-ack)', 'tcp[tcpflags] = tcp-rst', 'tcp[tcpflags] & tcp-syn != 0 and not tcp[tcpflags] & tcp-ack != 0',
  'icmp[icmptype] = icmp-echo', 'icmp[0] = 3 or icmp[0] = 11', 'icmp6[0] = 128', 'icmp6[icmp6type] = icmp6-echoreply',
  'ip[0] & 0xf != 5', 'ip[8] < 64', 'ip[2:2] > 40', 'ip[12:4] = 0x0a000001', 'ip[12:4] >= 0x0a000001 and ip[12:4] <= 0x0a000002', 'ip6[6] = 6', 'udp[4:2] >= 8', '(ip[2:2] - ((ip[0] & 0xf) << 2)) > 20',
  'ip[2:2] = len - 14', 'tcp[2:2] = tcp[0:2]', 'ip[ip[0] & 0xf] = 0', 'tcp[(tcp[12] >> 4) * 4] = 0x47', 'tcp[0:2] % 2 = 1', 'tcp[0:2] / 2 = 40', 'ip[4:2] | 1 = 1', 'ip[4:2] ^ 3 = 3', 'udp[0:2] + udp[2:2] > 1000', '5 < ip[8]', '(tcp port 80)', '((tcp) and (src port 80))',
  'icmp or icmp6 or ((tcp src port 80 or tcp src port 443) and (src net 10.0.0.0/30) and dst port 61000)',
];
const sets = {
  ethernet: { type: 1, expressions: [...both,
    'arp', 'rarp', 'arp host 10.0.0.1', 'arp src host 10.0.0.1', 'arp net 10.0.0.0/8', 'arp[6:2] = 2', 'arp or icmp or icmp6',
    'ether host 02:00:00:00:00:01', 'ether src 02:00:00:00:00:01', 'ether dst host 02:00:00:00:00:02', 'ether proto 0x0806', 'ether proto \\ip6', 'ether proto \\arp', 'ether[0] & 1 = 1', 'ether[12:2] = 0x0800',
    'arp or icmp or icmp6 or (((tcp src port 80 or tcp src portrange 8000-8100 or udp src port 53) and (dst port 61000)) and (src net 10.0.0.0/30 or src net fe80::/64))'] },
  raw: { type: 101, expressions: both },
};

// The program, or null for an expression that libpcap refuses.
function compiled(file, expression) {
  const run = spawnSync('tcpdump', ['-ddd', '-r', file, expression], { encoding: 'utf8' });
  if (run.error) throw run.error;
  if (run.status !== 0) console.error(`refused: ${expression}: ${run.stderr.trim().split('\n').at(-1)}`);
  return run.status === 0 ? run.stdout.trim().replaceAll('\n', ',') : null;
}

const dir = mkdtempSync(join(tmpdir(), 'filters-'));
const out = { by: execFileSync('tcpdump', ['--version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).split('\n').filter((l) => /^(tcpdump|libpcap) version/.test(l)).join(', ') };
for (const [link, { type, expressions }] of Object.entries(sets)) {
  const empty = Buffer.alloc(24);
  empty.writeUInt32LE(0xa1b2c3d4, 0); empty.writeUInt16LE(2, 4); empty.writeUInt16LE(4, 6); empty.writeUInt32LE(262144, 16); empty.writeUInt32LE(type, 20);
  writeFileSync(join(dir, link), empty);
  out[link] = Object.fromEntries(expressions.map((e) => [e, compiled(join(dir, link), e)]));
}
rmSync(dir, { recursive: true });
writeFileSync(join(dirname(fileURLToPath(import.meta.url)), 'filters.json'), `${JSON.stringify(out, null, 1)}\n`);
