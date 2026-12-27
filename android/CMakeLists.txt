cmake_minimum_required(VERSION 3.22.1)
project(nodejsmobilebridge)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

set(LIBNODE_DIR ${CMAKE_CURRENT_SOURCE_DIR}/libnode)

add_library(node SHARED IMPORTED)
set_target_properties(node PROPERTIES
  IMPORTED_LOCATION ${LIBNODE_DIR}/bin/${ANDROID_ABI}/libnode.so)

add_library(nodejsmobilebridge SHARED
  ${CMAKE_CURRENT_SOURCE_DIR}/../cpp/NodeBridge.cpp
  ${CMAKE_CURRENT_SOURCE_DIR}/src/main/cpp/NodeRuntime.cpp)

target_include_directories(nodejsmobilebridge PRIVATE
  ${CMAKE_CURRENT_SOURCE_DIR}/../cpp)
target_include_directories(nodejsmobilebridge SYSTEM PRIVATE
  ${LIBNODE_DIR}/include/node)

target_compile_options(nodejsmobilebridge PRIVATE -Wall -Wextra -fvisibility=hidden)
target_link_options(nodejsmobilebridge PRIVATE -Wl,-z,max-page-size=16384)
target_link_libraries(nodejsmobilebridge PRIVATE node log)
