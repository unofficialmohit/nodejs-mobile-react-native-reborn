# Compiler settings for native addons. Replaces the common.gypi of Node.js, which
# only has settings for desktop systems. Paths come from scripts/lib/targets.js.
{
  'variables': {
    'configuring_node%': 0,
    'library%': 'static_library',
    'visibility%': 'hidden',
    'openssl_fips%': '',
    'openssl_is_fips%': 'false',
    'v8_enable_inspector%': 1,
    'node_shared%': 'true',
    'libnode_dir%': '',
    'mobile_sdk%': '',
    'mobile_min_version%': '',
  },
  'target_defaults': {
    'default_configuration': 'Release',
    'defines': ['_LARGEFILE_SOURCE', '_FILE_OFFSET_BITS=64'],
    'configurations': {
      'Release': {
        'defines': ['NDEBUG'],
        'cflags': ['-O3', '-ffunction-sections', '-fdata-sections'],
        'xcode_settings': {'GCC_OPTIMIZATION_LEVEL': '3'},
      },
      'Debug': {
        'defines': ['DEBUG', '_DEBUG'],
        'cflags': ['-g', '-O0'],
      },
    },
    'cflags': ['-fPIC', '-pthread'],
    'cflags_cc': ['-std=gnu++20', '-fno-rtti', '-fno-exceptions'],
    'conditions': [
      ['OS=="android"', {
        'target_conditions': [
          ['_type=="loadable_module" or _type=="shared_library"', {
            'ldflags': [
              '-shared',
              '-L<(libnode_dir)',
              '-lnode',
              '-static-libstdc++',
              # Every addon has its own C++ runtime, which must stay private.
              '-Wl,--exclude-libs,libc++_static.a:libc++abi.a:libunwind.a',
              '-Wl,--gc-sections',
              '-Wl,-z,max-page-size=16384',
            ],
          }],
        ],
      }],
      ['OS=="ios"', {
        'xcode_settings': {
          'ALWAYS_SEARCH_USER_PATHS': 'NO',
          'CLANG_CXX_LANGUAGE_STANDARD': 'gnu++20',
          'CLANG_CXX_LIBRARY': 'libc++',
          # On, because packages usually only ask for it when the OS is "mac".
          'GCC_ENABLE_CPP_EXCEPTIONS': 'YES',
          'GCC_ENABLE_CPP_RTTI': 'YES',
          'GCC_SYMBOLS_PRIVATE_EXTERN': 'NO',
          'SDKROOT': '<(mobile_sdk)',
          'OTHER_LDFLAGS': [
            '-F<(libnode_dir)',
            '-framework NodeMobile',
          ],
        },
      }],
    ],
  },
}
