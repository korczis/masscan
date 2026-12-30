/*
    prints "status" message once per second to the commandline

    The status message indicates:
    - the rate in packets-per-second
    - %done
    - estimated time remaining of the scan
    - number of 'tcbs' (TCP control blocks) of active TCP connections

*/
#include "main-status.h"
#include "pixie-timer.h"
#include "unusedparm.h"
#include "main-globals.h"
#include "util-safefunc.h"
#include "util-bool.h"
#include <stdio.h>
#include <string.h>


/***************************************************************************
 * The seconds left at this rate. Before the first packets are counted the
 * rate is zero and the time infinite, which no integer can hold, so the
 * result stops at the most that the status line has room for.
 ***************************************************************************/
static unsigned
remaining_seconds(uint64_t count, uint64_t max_count, double rate)
{
    static const unsigned most = 9999*60*60 + 59*60 + 59;
    double seconds;

    if (count >= max_count)
        return 0;
    if (rate <= 0)
        return most;
    seconds = (max_count - count) / rate;
    return (seconds < most) ? (unsigned)seconds : most;
}

/***************************************************************************
 * The lines of --status-ndjson. The arguments stand in the order in which the
 * line names them. A format may not mix numbered ("%5$") and unnumbered
 * conversions: C leaves that undefined, and on macOS "found" was printed from
 * another argument. As literals the formats are checked by the compiler.
 ***************************************************************************/
struct StatusLine {
    double pps;
    double syn_rate;
    double synack_rate;
    double tcb_rate;
    double percent_done;
    unsigned time_remaining;
    int exiting;
    uint64_t found;
    uint64_t tcbs;
    uint64_t sent;
    uint64_t total;
};

/** Retries and resumes send more than was counted: then nothing remains. */
static uint64_t
remaining_probes(const struct StatusLine *s)
{
    return s->sent < s->total ? s->total - s->sent : 0;
}

/** {"state":"*","rate":{"kpps":24.99,"pps":24985.49,"synps":27763,"ackps":4,"tcbps":4},"tcb":33,"syn":246648} */
static int
json_infinite(char *buf, size_t size, const struct StatusLine *s)
{
    return snprintf(buf, size,
        "{\"state\":\"*\","
        "\"rate\":{\"kpps\":%.2f,\"pps\":%.2f,\"synps\":%.0f,\"ackps\":%.0f,\"tcbps\":%.0f},"
        "\"tcb\":%" PRIu64 ",\"syn\":%" PRIu64 "}\n",
        s->pps/1000.0, s->pps, s->syn_rate, s->synack_rate, s->tcb_rate,
        s->tcbs, s->sent);
}

/** {"state":"waiting","rate":{"kpps":0.00,"pps":0.00},"progress":{"percent":21.87,"seconds":4,"found":56,"syn":{"sent":341436,"total":1561528,"remaining":1220092}}} */
static int
json_waiting(char *buf, size_t size, const struct StatusLine *s)
{
    return snprintf(buf, size,
        "{\"state\":\"waiting\","
        "\"rate\":{\"kpps\":%.2f,\"pps\":%.2f},"
        "\"progress\":{\"percent\":%.2f,\"seconds\":%d,\"found\":%" PRIu64 ","
        "\"syn\":{\"sent\":%" PRIu64 ",\"total\":%" PRIu64 ",\"remaining\":%" PRIu64 "}}}\n",
        s->pps/1000.0, s->pps, s->percent_done, s->exiting, s->found,
        s->sent, s->total, remaining_probes(s));
}

/** {"state":"running","rate":{"kpps":24.92,"pps":24923.07},"progress":{"percent":9.77,"eta":{"hours":0,"mins":0,"seconds":55},"syn":{"sent":152510,"total":1561528,"remaining":1409018},"found":27}} */
static int
json_running(char *buf, size_t size, const struct StatusLine *s)
{
    return snprintf(buf, size,
        "{\"state\":\"running\","
        "\"rate\":{\"kpps\":%.2f,\"pps\":%.2f},"
        "\"progress\":{\"percent\":%.2f,\"eta\":{\"hours\":%u,\"mins\":%u,\"seconds\":%u},"
        "\"syn\":{\"sent\":%" PRIu64 ",\"total\":%" PRIu64 ",\"remaining\":%" PRIu64 "},"
        "\"found\":%" PRIu64 "}}\n",
        s->pps/1000.0, s->pps, s->percent_done,
        s->time_remaining/60/60, s->time_remaining/60%60, s->time_remaining%60,
        s->sent, s->total, remaining_probes(s), s->found);
}

/** Every field has a value of its own, so that a line which takes one for another differs. */
static int
json_selftest(void)
{
    static const struct StatusLine line = {1500.0, 11.0, 12.0, 13.0, 21.5, 3723, 7, 14, 15, 1000, 4000};
    static const struct StatusLine over = {0, 0, 0, 0, 100.0, 0, 0, 0, 0, 5000, 4000};
    static const struct {
        int (*format)(char *buf, size_t size, const struct StatusLine *s);
        const struct StatusLine *line;
        const char *expected;
    } tests[] = {
        {json_infinite, &line, "{\"state\":\"*\",\"rate\":{\"kpps\":1.50,\"pps\":1500.00,\"synps\":11,\"ackps\":12,\"tcbps\":13},\"tcb\":15,\"syn\":1000}\n"},
        {json_waiting, &line, "{\"state\":\"waiting\",\"rate\":{\"kpps\":1.50,\"pps\":1500.00},\"progress\":{\"percent\":21.50,\"seconds\":7,\"found\":14,\"syn\":{\"sent\":1000,\"total\":4000,\"remaining\":3000}}}\n"},
        {json_running, &line, "{\"state\":\"running\",\"rate\":{\"kpps\":1.50,\"pps\":1500.00},\"progress\":{\"percent\":21.50,\"eta\":{\"hours\":1,\"mins\":2,\"seconds\":3},\"syn\":{\"sent\":1000,\"total\":4000,\"remaining\":3000},\"found\":14}}\n"},
        {json_waiting, &over, "{\"state\":\"waiting\",\"rate\":{\"kpps\":0.00,\"pps\":0.00},\"progress\":{\"percent\":100.00,\"seconds\":0,\"found\":0,\"syn\":{\"sent\":5000,\"total\":4000,\"remaining\":0}}}\n"},
        {json_running, &over, "{\"state\":\"running\",\"rate\":{\"kpps\":0.00,\"pps\":0.00},\"progress\":{\"percent\":100.00,\"eta\":{\"hours\":0,\"mins\":0,\"seconds\":0},\"syn\":{\"sent\":5000,\"total\":4000,\"remaining\":0},\"found\":0}}\n"},
    };
    size_t i;

    for (i = 0; i < sizeof(tests)/sizeof(tests[0]); i++) {
        char buf[512];
        tests[i].format(buf, sizeof(buf), tests[i].line);
        if (strcmp(buf, tests[i].expected) != 0) {
            fprintf(stderr, "[-] status: line #%u: %s", (unsigned)i, buf);
            return 1;
        }
    }
    return 0;
}

/***************************************************************************
 ***************************************************************************/
int
status_selftest(void)
{
    static const struct {
        uint64_t count, max_count;
        double rate;
        unsigned seconds;
    } tests[] = {
        {0, 0, 0.0, 0},
        {10, 10, 0.0, 0},
        {11, 10, 5.0, 0},           /* retries send more than was planned */
        {0, 10, 0.0, 9999*3600+3599},
        {0, 0xffffffffffffffffULL, 0.5, 9999*3600+3599},
        {0, 7200, 1.0, 7200},
        {5400, 7200, 100.0, 18}
    };
    size_t i;

    for (i=0; i<sizeof(tests)/sizeof(tests[0]); i++) {
        unsigned seconds = remaining_seconds(tests[i].count, tests[i].max_count, tests[i].rate);
        if (seconds != tests[i].seconds) {
            fprintf(stderr, "[-] status: test #%u: %u seconds remaining\n", (unsigned)i, seconds);
            return 1;
        }
    }
    return json_selftest();
}

/***************************************************************************
 * Print a status message about once-per-second to the command-line. This
 * algorithm is a little funky because checking the timestamp on EVERY
 * packet is slow.
 ***************************************************************************/
void
status_print(
    struct Status *status,
    uint64_t count,
    uint64_t max_count,
    double pps,
    uint64_t total_tcbs,
    uint64_t total_synacks,
    uint64_t total_syns,
    uint64_t exiting,
    bool json_status)
{
    double elapsed_time;
    double rate;
    double now;
    double percent_done;
    unsigned time_remaining;
    uint64_t current_tcbs = 0;
    uint64_t current_synacks = 0;
    uint64_t current_syns = 0;
    double tcb_rate = 0.0;
    double synack_rate = 0.0;
    double syn_rate = 0.0;
    double kpps = pps / 1000;

    /*
     * ####  FUGGLY TIME HACK  ####
     *
     * PF_RING doesn't timestamp packets well, so we can't base time from
     * incoming packets. Checking the time ourself is too ugly on per-packet
     * basis. Therefore, we are going to create a global variable that keeps
     * the time, and update that variable whenever it's convenient. This
     * is one of those convenient places.
     */
    global_now = time(0);


    /* Get the time. NOTE: this is CLOCK_MONOTONIC_RAW on Linux, not
     * wall-clock time. */
    now = (double)pixie_gettime();

    /* Figure how many SECONDS have elapsed, in a floating point value.
     * Since the above timestamp is in microseconds, we need to
     * shift it by 1-million
     */
    elapsed_time = (now - status->last.clock)/1000000.0;
    if (elapsed_time <= 0)
        return;

    /* Figure out the "packets-per-second" number, which is just:
     *
     *  rate = packets_sent / elapsed_time;
     */
    rate = (count - status->last.count)*1.0/elapsed_time;

    /*
     * Smooth the number by averaging over the last 8 seconds
     */
     status->last_rates[status->last_count++ & 0x7] = rate;
     rate =     status->last_rates[0]
                + status->last_rates[1]
                + status->last_rates[2]
                + status->last_rates[3]
                + status->last_rates[4]
                + status->last_rates[5]
                + status->last_rates[6]
                + status->last_rates[7]
                ;
    rate /= 8;
    /*if (rate == 0)
        return;*/

    /*
     * Calculate "percent-done", which is just the total number of
     * packets sent divided by the number we need to send.
     */
    percent_done = count < max_count ? count*100.0/max_count : 100.0;


    /*
     * Calculate the time remaining in the scan
     */
    time_remaining = remaining_seconds(count, max_count, rate);

    /*
     * some other stats
     */
    if (total_tcbs) {
        current_tcbs = total_tcbs - status->total_tcbs;
        status->total_tcbs = total_tcbs;
        tcb_rate = (1.0*current_tcbs)/elapsed_time;
    }
    if (total_synacks) {
        current_synacks = total_synacks - status->total_synacks;
        status->total_synacks = total_synacks;
        synack_rate = (1.0*current_synacks)/elapsed_time;
    }
    if (total_syns) {
        current_syns = total_syns - status->total_syns;
        status->total_syns = total_syns;
        syn_rate = (1.0*current_syns)/elapsed_time;
    }

    /*
     * Print the message to <stderr> so that <stdout> can be redirected
     * to a file (<stdout> reports what systems were found).
     */

    if (json_status) {
        struct StatusLine line = {0};
        char buf[512];

        line.pps = pps;
        line.syn_rate = syn_rate;
        line.synack_rate = synack_rate;
        line.tcb_rate = tcb_rate;
        line.percent_done = percent_done;
        line.time_remaining = time_remaining;
        line.exiting = (int)exiting;
        line.found = total_synacks;
        line.tcbs = total_tcbs;
        line.sent = count;
        line.total = max_count;
        if (status->is_infinite)
            json_infinite(buf, sizeof(buf), &line);
        else if (is_tx_done)
            json_waiting(buf, sizeof(buf), &line);
        else
            json_running(buf, sizeof(buf), &line);
        fputs(buf, stderr);
    } else if (status->is_infinite) {
        fprintf(stderr,
            "rate:%6.2f-kpps, syn/s=%.0f ack/s=%.0f tcb-rate=%.0f, %" PRIu64 "-tcbs,         \r",
                kpps,
                syn_rate,
                synack_rate,
                tcb_rate,
                total_tcbs);
    } else {
        if (is_tx_done) {
            fprintf(stderr,
                "rate:%6.2f-kpps, %5.2f%% done, waiting %d-secs, found=%" PRIu64 "       \r",
                    pps/1000.0,
                    percent_done,
                    (int)exiting,
                    total_synacks);
            
        } else {
            fprintf(stderr,
                "rate:%6.2f-kpps, %5.2f%% done,%4u:%02u:%02u remaining, found=%" PRIu64 "       \r",
                pps/1000.0,
                percent_done,
                time_remaining/60/60,
                time_remaining/60%60,
                time_remaining%60,
                total_synacks);
        }
    }
    fflush(stderr);

    /*
     * Remember the values to be diffed against the next time around
     */
    status->last.clock = now;
    status->last.count = count;
}

/***************************************************************************
 ***************************************************************************/
void
status_finish(struct Status *status)
{
    UNUSEDPARM(status);
    fprintf(stderr,
"                                                                             \r");
}

/***************************************************************************
 ***************************************************************************/
void
status_start(struct Status *status)
{
    memset(status, 0, sizeof(*status));
    status->last.clock = clock();
    status->last.time = time(0);
    status->last.count = 0;
    status->timer = 0x1;
}
