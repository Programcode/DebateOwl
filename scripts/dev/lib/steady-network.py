"""Run a command whose Chrome does not notice network interfaces coming and going.

    python3 scripts/dev/lib/steady-network.py npx playwright test ...

Chrome drops page loads with ERR_NETWORK_CHANGED when any interface changes, and
every Docker container that starts or stops on this machine changes one. It
watches through a netlink socket and has no switch to turn that off. Without the
socket it assumes a steady connection, so a seccomp filter refuses netlink to
the command and its children. They also lose os.networkInterfaces() and `sudo`.
"""
import ctypes
import os
import struct
import sys

SOCKET_SYSCALL = {"x86_64": 41, "aarch64": 198}.get(os.uname().machine)

if sys.platform == "linux" and SOCKET_SYSCALL:
    PR_SET_NO_NEW_PRIVS, PR_SET_SECCOMP, SECCOMP_MODE_FILTER = 38, 22, 2
    AF_NETLINK, EAFNOSUPPORT = 16, 97
    LOAD, JUMP_IF_EQUAL, RETURN = 0x20, 0x15, 0x06
    ALLOW, ERRNO = 0x7FFF0000, 0x00050000
    rules = [
        (LOAD, 0, 0, 0),  # syscall number
        (JUMP_IF_EQUAL, 0, 3, SOCKET_SYSCALL),
        (LOAD, 0, 0, 16),  # first argument: address family
        (JUMP_IF_EQUAL, 0, 1, AF_NETLINK),
        (RETURN, 0, 0, ERRNO | EAFNOSUPPORT),
        (RETURN, 0, 0, ALLOW),
    ]
    code = ctypes.create_string_buffer(b"".join(struct.pack("HBBI", *rule) for rule in rules))
    program = ctypes.create_string_buffer(struct.pack("HP", len(rules), ctypes.addressof(code)))
    libc = ctypes.CDLL(None, use_errno=True)
    if libc.prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) or libc.prctl(PR_SET_SECCOMP, SECCOMP_MODE_FILTER, program):
        print(f"steady-network: no filter ({os.strerror(ctypes.get_errno())}); running without it", file=sys.stderr)

os.execvp(sys.argv[1], sys.argv[1:])
