#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成 XiaoGaoSanFu.xcodeproj/project.pbxproj（不依赖 XcodeGen）"""
import os
import hashlib

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
PROJ = os.path.join(ROOT, 'XiaoGaoSanFu.xcodeproj')


def uid(name):
    return hashlib.md5(name.encode()).hexdigest()[:24].upper()


SOURCES = ['AppDelegate.swift', 'SceneDelegate.swift', 'WebViewController.swift', 'Bridge.swift', 'LocalServer.swift', 'LanServer.swift']

SRC_BUILD = [uid('src:' + s) for s in SOURCES]
SRC_REF = [uid('ref:' + s) for s in SOURCES]
WWW_REF = uid('ref:www')
WWW_BUILD = uid('build:www')
PLIST_REF = uid('ref:Info.plist')
ASSETS_REF = uid('ref:Assets.xcassets')
ASSETS_BUILD = uid('build:Assets.xcassets')
PRODUCT_REF = uid('ref:product')

MAIN_GROUP = uid('group:main')
SRC_GROUP = uid('group:sources')
RES_GROUP = uid('group:resources')
PROD_GROUP = uid('group:products')

TARGET = uid('target')
PROJECT = uid('project')

SOURCES_PHASE = uid('phase:sources')
FRAMEWORKS_PHASE = uid('phase:frameworks')
RESOURCES_PHASE = uid('phase:resources')

CFG_LIST_PROJ = uid('cfglist:proj')
CFG_LIST_TGT = uid('cfglist:tgt')
CFG_PROJ_DBG = uid('cfg:proj:debug')
CFG_PROJ_REL = uid('cfg:proj:release')
CFG_TGT_DBG = uid('cfg:tgt:debug')
CFG_TGT_REL = uid('cfg:tgt:release')


def build_files():
    out = []
    for ref, b in zip(SRC_REF, SRC_BUILD):
        out.append('\t\t%s /* %s in Sources */ = {isa = PBXBuildFile; fileRef = %s /* %s */; };' % (b, 'src', ref, 'src'))
    out.append('\t\t%s /* www in Resources */ = {isa = PBXBuildFile; fileRef = %s /* www */; };' % (WWW_BUILD, WWW_REF))
    out.append('\t\t%s /* Assets.xcassets in Resources */ = {isa = PBXBuildFile; fileRef = %s /* Assets.xcassets */; };' % (ASSETS_BUILD, ASSETS_REF))
    return '\n'.join(out)


def file_refs():
    out = []
    for ref, s in zip(SRC_REF, SOURCES):
        out.append('\t\t%s /* %s */ = {isa = PBXFileReference; lastKnownFileType = sourcecode.swift; path = %s; sourceTree = "<group>"; };' % (ref, s, s))
    out.append('\t\t%s /* www */ = {isa = PBXFileReference; lastKnownFileType = folder; path = www; sourceTree = "<group>"; };' % WWW_REF)
    out.append('\t\t%s /* Info.plist */ = {isa = PBXFileReference; lastKnownFileType = text.plist.xml; path = Info.plist; sourceTree = "<group>"; };' % PLIST_REF)
    out.append('\t\t%s /* Assets.xcassets */ = {isa = PBXFileReference; lastKnownFileType = folder.assetcatalog; path = Assets.xcassets; sourceTree = "<group>"; };' % ASSETS_REF)
    out.append('\t\t%s /* XiaoGaoSanFu.app */ = {isa = PBXFileReference; explicitFileType = wrapper.application; includeInIndex = 0; path = XiaoGaoSanFu.app; sourceTree = BUILT_PRODUCTS_DIR; };' % PRODUCT_REF)
    return '\n'.join(out)


def sources_phase():
    out = []
    for ref, b, s in zip(SRC_REF, SRC_BUILD, SOURCES):
        out.append('\t\t\t\t%s /* %s in Sources */,' % (b, s))
    return '\n'.join(out)


PBX = '''// !$*UTF8*$!
{{
	archiveVersion = 1;
	classes = {{
	}};
	objectVersion = 56;
	objects = {{

/* Begin PBXBuildFile section */
{build_files}
/* End PBXBuildFile section */

/* Begin PBXFileReference section */
{file_refs}
/* End PBXFileReference section */

/* Begin PBXFrameworksBuildPhase section */
		{frameworks_phase} /* Frameworks */ = {{
			isa = PBXFrameworksBuildPhase;
			buildActionMask = 2147483647;
			files = (
			);
			runOnlyForDeploymentPostprocessing = 0;
		}};
/* End PBXFrameworksBuildPhase section */

/* Begin PBXGroup section */
		{main_group} = {{
			isa = PBXGroup;
			children = (
				{src_group} /* XiaoGaoSanFu */,
				{prod_group} /* Products */,
			);
			sourceTree = "<group>";
		}};
		{src_group} /* XiaoGaoSanFu */ = {{
			isa = PBXGroup;
			children = (
{src_children}
				{plist_ref} /* Info.plist */,
				{assets_ref} /* Assets.xcassets */,
				{www_ref} /* www */,
			);
			path = XiaoGaoSanFu;
			sourceTree = "<group>";
		}};
		{prod_group} /* Products */ = {{
			isa = PBXGroup;
			children = (
				{product_ref} /* XiaoGaoSanFu.app */,
			);
			name = Products;
			sourceTree = "<group>";
		}};
/* End PBXGroup section */

/* Begin PBXNativeTarget section */
		{target} /* XiaoGaoSanFu */ = {{
			isa = PBXNativeTarget;
			buildConfigurationList = {cfg_list_tgt} /* Build configuration list for PBXNativeTarget "XiaoGaoSanFu" */;
			buildPhases = (
				{sources_phase} /* Sources */,
				{frameworks_phase} /* Frameworks */,
				{resources_phase} /* Resources */,
			);
			buildRules = (
			);
			dependencies = (
			);
			name = XiaoGaoSanFu;
			productName = XiaoGaoSanFu;
			productReference = {product_ref} /* XiaoGaoSanFu.app */;
			productType = "com.apple.product-type.application";
		}};
/* End PBXNativeTarget section */

/* Begin PBXProject section */
		{project} /* Project object */ = {{
			isa = PBXProject;
			attributes = {{
				BuildIndependentTargetsInParallel = 1;
				LastSwiftUpdateCheck = 1500;
				LastUpgradeCheck = 1500;
				TargetAttributes = {{
					{target} = {{
						CreatedOnToolsVersion = 15.0;
					}};
				}};
			}};
			buildConfigurationList = {cfg_list_proj} /* Build configuration list for PBXProject "XiaoGaoSanFu" */;
			compatibilityVersion = "Xcode 14.0";
			developmentRegion = en;
			hasScannedForEncodings = 0;
			knownRegions = (
				en,
				Base,
			);
			mainGroup = {main_group};
			productRefGroup = {prod_group} /* Products */;
			projectDirPath = "";
			projectRoot = "";
			targets = (
				{target} /* XiaoGaoSanFu */,
			);
		}};
/* End PBXProject section */

/* Begin PBXResourcesBuildPhase section */
		{resources_phase} /* Resources */ = {{
			isa = PBXResourcesBuildPhase;
			buildActionMask = 2147483647;
			files = (
				{www_build} /* www in Resources */,
				{assets_build} /* Assets.xcassets in Resources */,
			);
			runOnlyForDeploymentPostprocessing = 0;
		}};
/* End PBXResourcesBuildPhase section */

/* Begin PBXSourcesBuildPhase section */
		{sources_phase} /* Sources */ = {{
			isa = PBXSourcesBuildPhase;
			buildActionMask = 2147483647;
			files = (
{sources_files}
			);
			runOnlyForDeploymentPostprocessing = 0;
		}};
/* End PBXSourcesBuildPhase section */

/* Begin XCBuildConfiguration section */
		{cfg_proj_dbg} /* Debug */ = {{
			isa = XCBuildConfiguration;
			buildSettings = {{
				ALWAYS_SEARCH_USER_PATHS = NO;
				CLANG_ENABLE_MODULES = YES;
				CLANG_ENABLE_OBJC_ARC = YES;
				COPY_PHASE_STRIP = NO;
				ENABLE_STRICT_OBJC_MSGSEND = YES;
				GCC_DYNAMIC_NO_PIC = NO;
				GCC_OPTIMIZATION_LEVEL = 0;
				IPHONEOS_DEPLOYMENT_TARGET = 14.0;
				MTL_ENABLE_DEBUG_INFO = INCLUDE_SOURCE;
				ONLY_ACTIVE_ARCH = YES;
				SDKROOT = iphoneos;
				SWIFT_ACTIVE_COMPILATION_CONDITIONS = DEBUG;
				SWIFT_OPTIMIZATION_LEVEL = "-Onone";
				SWIFT_VERSION = 5.0;
			}};
			name = Debug;
		}};
		{cfg_proj_rel} /* Release */ = {{
			isa = XCBuildConfiguration;
			buildSettings = {{
				ALWAYS_SEARCH_USER_PATHS = NO;
				CLANG_ENABLE_MODULES = YES;
				CLANG_ENABLE_OBJC_ARC = YES;
				COPY_PHASE_STRIP = NO;
				ENABLE_NS_ASSERTIONS = NO;
				IPHONEOS_DEPLOYMENT_TARGET = 14.0;
				MTL_ENABLE_DEBUG_INFO = NO;
				SDKROOT = iphoneos;
				SWIFT_COMPILATION_MODE = wholemodule;
				SWIFT_OPTIMIZATION_LEVEL = "-O";
				SWIFT_VERSION = 5.0;
				VALIDATE_PRODUCT = YES;
			}};
			name = Release;
		}};
		{cfg_tgt_dbg} /* Debug */ = {{
			isa = XCBuildConfiguration;
			buildSettings = {{
				ASSETCATALOG_COMPILER_APPICON_NAME = AppIcon;
				CODE_SIGN_STYLE = Automatic;
				CURRENT_PROJECT_VERSION = 1;
				GENERATE_INFOPLIST_FILE = NO;
				INFOPLIST_FILE = XiaoGaoSanFu/Info.plist;
				LD_RUNPATH_SEARCH_PATHS = (
					"$(inherited)",
					"@executable_path/Frameworks",
				);
				MARKETING_VERSION = 1.0;
				PRODUCT_BUNDLE_IDENTIFIER = com.xiaogao.sanfu;
				PRODUCT_NAME = "$(TARGET_NAME)";
				SWIFT_EMIT_LOC_STRINGS = YES;
				TARGETED_DEVICE_FAMILY = "1,2";
			}};
			name = Debug;
		}};
		{cfg_tgt_rel} /* Release */ = {{
			isa = XCBuildConfiguration;
			buildSettings = {{
				ASSETCATALOG_COMPILER_APPICON_NAME = AppIcon;
				CODE_SIGN_STYLE = Automatic;
				CURRENT_PROJECT_VERSION = 1;
				GENERATE_INFOPLIST_FILE = NO;
				INFOPLIST_FILE = XiaoGaoSanFu/Info.plist;
				LD_RUNPATH_SEARCH_PATHS = (
					"$(inherited)",
					"@executable_path/Frameworks",
				);
				MARKETING_VERSION = 1.0;
				PRODUCT_BUNDLE_IDENTIFIER = com.xiaogao.sanfu;
				PRODUCT_NAME = "$(TARGET_NAME)";
				SWIFT_EMIT_LOC_STRINGS = YES;
				TARGETED_DEVICE_FAMILY = "1,2";
			}};
			name = Release;
		}};
/* End XCBuildConfiguration section */

/* Begin XCConfigurationList section */
		{cfg_list_proj} /* Build configuration list for PBXProject "XiaoGaoSanFu" */ = {{
			isa = XCConfigurationList;
			buildConfigurations = (
				{cfg_proj_dbg} /* Debug */,
				{cfg_proj_rel} /* Release */,
			);
			defaultConfigurationIsVisible = 0;
			defaultConfigurationName = Release;
		}};
		{cfg_list_tgt} /* Build configuration list for PBXNativeTarget "XiaoGaoSanFu" */ = {{
			isa = XCConfigurationList;
			buildConfigurations = (
				{cfg_tgt_dbg} /* Debug */,
				{cfg_tgt_rel} /* Release */,
			);
			defaultConfigurationIsVisible = 0;
			defaultConfigurationName = Release;
		}};
/* End XCConfigurationList section */
	}};
	rootObject = {project} /* Project object */;
}}
'''


def main():
    src_children = '\n'.join('\t\t\t\t%s /* %s */,' % (r, s) for r, s in zip(SRC_REF, SOURCES))
    txt = PBX.format(
        build_files=build_files(),
        file_refs=file_refs(),
        frameworks_phase=FRAMEWORKS_PHASE,
        main_group=MAIN_GROUP,
        src_group=SRC_GROUP,
        src_children=src_children,
        plist_ref=PLIST_REF,
        assets_ref=ASSETS_REF,
        www_ref=WWW_REF,
        prod_group=PROD_GROUP,
        product_ref=PRODUCT_REF,
        target=TARGET,
        project=PROJECT,
        cfg_list_tgt=CFG_LIST_TGT,
        cfg_list_proj=CFG_LIST_PROJ,
        sources_phase=SOURCES_PHASE,
        resources_phase=RESOURCES_PHASE,
        www_build=WWW_BUILD,
        assets_build=ASSETS_BUILD,
        sources_files=sources_phase(),
        cfg_proj_dbg=CFG_PROJ_DBG,
        cfg_proj_rel=CFG_PROJ_REL,
        cfg_tgt_dbg=CFG_TGT_DBG,
        cfg_tgt_rel=CFG_TGT_REL,
    )
    os.makedirs(PROJ, exist_ok=True)
    with open(os.path.join(PROJ, 'project.pbxproj'), 'w', encoding='utf-8') as f:
        f.write(txt)
    print('written', os.path.join(PROJ, 'project.pbxproj'), len(txt))


if __name__ == '__main__':
    main()
