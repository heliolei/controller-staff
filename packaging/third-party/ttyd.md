The file is ttyd's own release binary for x86_64; controller-staff did not change or rebuild it. It is linked statically, so the
C library (musl) and GCC's support library (libgcc) are inside it.

**libgcc.** It is under the GNU General Public License, version 3 or later, with the GCC Runtime Library Exception 3.1 (text
below). As we read it, the exception lets a program compiled with GCC be passed on under its own terms with libgcc in it, so
ttyd stays under the MIT License. What was found of libgcc in this binary is one function, the 128-bit division `__udivti3`.
ttyd's build used GCC 11.2.1, snapshot 20211120. Its source is GCC's repository at revision
`c2079b9a7879ec4da5632f7282fa5732404af8c5`, for example in the mirror
<https://github.com/gcc-mirror/gcc/tree/c2079b9a7879ec4da5632f7282fa5732404af8c5/libgcc>. The GPL itself is at
<https://www.gnu.org/licenses/gpl-3.0.html>, and on Debian in `/usr/share/common-licenses/GPL-3`.
