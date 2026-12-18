#ifndef PROTO_SMB_H
#define PROTO_SMB_H
#include "proto-banner1.h"

extern struct ProtocolParserStream banner_smb0;
extern struct ProtocolParserStream banner_smb1;
extern struct ProtocolParserStream banner_smb1_v1;

/**
 * What opens an SMB conversation. The command line parameter:
 *   --hello smbv1
 * forces negotiation down to SMBv1. This is because some machines
 * have faulty SMBv2 implementations. SMBv2, though, is the default negotiation
 * because Win10 disables SMBv1 by default.
 */
const struct ProtocolParserStream *
smb1_stream(const struct Banner1 *banner1);

#endif
