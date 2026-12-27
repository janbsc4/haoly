cmake_minimum_required(VERSION 3.22)
project(haoly LANGUAGES CXX)

set(HAOLY_VERSION "0.1" CACHE STRING "Version number")
set(HAOLY_UPDATE_KEY "" CACHE STRING "Public key of the updates it installs, or nothing for none")
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_AUTOMOC ON)

find_package(Qt6 6.8 REQUIRED COMPONENTS Core Gui Widgets Svg Network Test)

file(GLOB sources CONFIGURE_DEPENDS *.cpp *.h)
list(REMOVE_ITEM sources ${CMAKE_SOURCE_DIR}/main.cpp)
add_library(app OBJECT ${sources})
target_compile_options(app PUBLIC -Wall -Wextra -Werror)
# haoly.h describes the last one; linux/package/core.sh builds it.
target_include_directories(app PRIVATE $ENV{ONNX_ROOT}/include)
target_link_libraries(app PUBLIC Qt6::Widgets Qt6::Svg Qt6::Network ${CMAKE_SOURCE_DIR}/../build/libhaoly.so
  $ENV{ONNX_ROOT}/lib/libonnxruntime.so)

add_executable(haoly main.cpp)
target_compile_definitions(haoly PRIVATE HAOLY_VERSION="${HAOLY_VERSION}" HAOLY_UPDATE_KEY="${HAOLY_UPDATE_KEY}")
target_link_libraries(haoly PRIVATE app)
# Only our own folder: which Qt it gets is for AppRun to decide.
set_target_properties(haoly PROPERTIES
  BUILD_RPATH "$ORIGIN/../lib;$ORIGIN/.." BUILD_WITH_INSTALL_RPATH ON INSTALL_RPATH "$ORIGIN/../lib;$ORIGIN/..")

add_executable(haoly-tests tests/windowtests.cpp)
target_include_directories(haoly-tests PRIVATE ${CMAKE_SOURCE_DIR})
target_compile_definitions(haoly-tests PRIVATE HAOLY_RESOURCES="${CMAKE_SOURCE_DIR}/../Generated/Resources"
  HAOLY_VOICE="${CMAKE_SOURCE_DIR}/../build/voice")
target_link_libraries(haoly-tests PRIVATE app Qt6::Test)
