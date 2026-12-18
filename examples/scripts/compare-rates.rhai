// Compare rates
// Plans the same scan at several rates and says how long each would take. Nothing is sent.
// params: {"range": ["10.0.0.0/24"], "ports": "1-1024", "rates": [100, 1000, 10000]}

let compared = [];
for rate in params.rates {
    let plan = scan_plan(#{ range: params.range, ports: params.ports, rate: rate });
    print(`${rate} pps: ${plan.probes} probes in ${plan.seconds} s`);
    compared.push(#{ rate: rate, seconds: plan.seconds, admitted: plan.admitted });
}
compared
